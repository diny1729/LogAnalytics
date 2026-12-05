# Single Master Automation Script: Build, Push to ACR, Prompt Confirmation, & Deploy to AKS
# Compatible with both Windows VM and Linux VM running PowerShell (pwsh / Windows PowerShell)
param (
    [string]$ConfigFile = "../aks/deploy-config.json",
    [switch]$AutoApprove,
    [switch]$UseAcrBuild,
    [string]$TagOverride,
    [string]$Namespace = "",
    [string]$Platform = "linux/amd64"
)

$ErrorActionPreference = "Stop"

# Detect host OS (Windows VM vs Linux VM)
$CurrentOS = if ($PSVersionTable.Platform) { $PSVersionTable.Platform } elseif ($IsLinux) { "Linux" } else { "Windows" }
Write-Host "=================================================================" -ForegroundColor Cyan
Write-Host "  LogAnalytics Production Deployment Pipeline" -ForegroundColor Cyan
Write-Host "  Host Environment : $CurrentOS VM" -ForegroundColor Cyan
Write-Host "  PowerShell Engine: $($PSVersionTable.PSVersion)" -ForegroundColor Cyan
Write-Host "  Target Platform  : $Platform" -ForegroundColor Cyan
Write-Host "=================================================================" -ForegroundColor Cyan

# Determine path to config file
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not ([System.IO.Path]::IsPathRooted($ConfigFile))) {
    $ResolvedConfigFile = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir $ConfigFile))
}
else {
    $ResolvedConfigFile = [System.IO.Path]::GetFullPath($ConfigFile)
}

if (-not (Test-Path $ResolvedConfigFile)) {
    Write-Error "Configuration file not found at: $ResolvedConfigFile. Please copy aks/deploy-config.example.json to aks/deploy-config.json and set your credentials."
    exit 1
}

Write-Host "Reading deployment parameters from config file: $ResolvedConfigFile..." -ForegroundColor Green
$Config = Get-Content $ResolvedConfigFile | ConvertFrom-Json

# Override image tag if specified as command-line parameter
if ($TagOverride) {
    $Config.ImageTag = $TagOverride
}

# Validate placeholders
if ($Config.AcrName -like "*<*" -or $Config.ClusterName -like "*<*" -or $Config.ResourceGroup -like "*<*") {
    Write-Host "WARNING: Configuration file contains placeholder values (<your-acr-name>, etc.)." -ForegroundColor Yellow
    Write-Host "Please edit $ResolvedConfigFile with your actual Azure Resource Group, Cluster Name, and ACR Registry." -ForegroundColor Yellow
}

$AcrName = $Config.AcrName
$ImageName = $Config.ImageName
$ImageTag = $Config.ImageTag
$ResourceGroup = $Config.ResourceGroup
$ClusterName = $Config.ClusterName
$SubscriptionId = $Config.SubscriptionId
if (-not $Namespace) {
    $Namespace = if ($Config.Namespace -and $Config.Namespace -notlike "*<*") { $Config.Namespace } else { "default" }
}
$FullImageName = "${AcrName}.azurecr.io/${ImageName}:${ImageTag}"

# Step 1: Azure Subscription Context
if ($SubscriptionId -and $SubscriptionId -notlike "*<*") {
    Write-Host "Setting Azure Subscription context: $SubscriptionId..." -ForegroundColor Cyan
    az account set --subscription $SubscriptionId
}

# Step 2 & 3: Build & Push Production Image (uses local Docker Buildx if running, or 'az acr build' fallback)
$BuildPushScript = Join-Path $ScriptDir "build-push-acr.ps1"
& $BuildPushScript -AcrName $AcrName -ImageName $ImageName -ImageTag $ImageTag -Platform $Platform -ConfigFile $ResolvedConfigFile -UseAcrBuild:$UseAcrBuild
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to build and push the production image to ACR."
    exit 1
}

# Step 4: Confirmation Prompt before AKS Deployment
Write-Host ""
Write-Host "=================================================================" -ForegroundColor Yellow
Write-Host "                AKS DEPLOYMENT CONFIRMATION                      " -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor Yellow
Write-Host "  Target Subscription : $SubscriptionId"
Write-Host "  Resource Group      : $ResourceGroup"
Write-Host "  AKS Cluster Name    : $ClusterName"
Write-Host "  Kubernetes Namespace: $Namespace"
Write-Host "  Pushed Image Tag    : $FullImageName"
Write-Host "=================================================================" -ForegroundColor Yellow

if (-not $AutoApprove) {
    $Confirm = Read-Host "Do you want to proceed with deploying to AKS cluster '$ClusterName' (namespace: '$Namespace')? (Y/N)"
    if ($Confirm -notmatch "^[Yy](es)?$") {
        Write-Host "Deployment to AKS cancelled by user. Image is pushed to ACR." -ForegroundColor Cyan
        exit 0
    }
}

# Step 5: Connect to AKS Cluster & Set Target Namespace
Write-Host "Fetching AKS credentials for cluster: $ClusterName in resource group: $ResourceGroup..." -ForegroundColor Cyan
az aks get-credentials --resource-group $ResourceGroup --name $ClusterName --overwrite-existing

Write-Host "Setting active Kubernetes namespace to '$Namespace'..." -ForegroundColor Cyan
if ($Namespace -ne "default") {
    $null = kubectl get namespace $Namespace 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Creating namespace '$Namespace'..." -ForegroundColor Yellow
        kubectl create namespace $Namespace
    }
}
kubectl config set-context --current --namespace=$Namespace

# Step 6: Apply Secret Manifest
$SecretPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/secret.yaml"))
if (Test-Path $SecretPath) {
    Write-Host "Applying Kubernetes Secrets from $SecretPath to namespace '$Namespace'..." -ForegroundColor Green
    kubectl apply -n $Namespace -f $SecretPath
}
else {
    Write-Host "Warning: Secret manifest not found at $SecretPath. Skipping secret apply." -ForegroundColor Yellow
}

# Step 7: Apply Redis Cache Deployment & Service Manifest
$RedisPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/redis-deployment.yaml"))
if (Test-Path $RedisPath) {
    Write-Host "Applying Redis 1GB Cache Pod and Service manifest from $RedisPath to namespace '$Namespace'..." -ForegroundColor Green
    kubectl apply -n $Namespace -f $RedisPath
}

# Step 8: Apply App Deployment Manifest (with dynamic image replacement)
$DeploymentPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/deployment.yaml"))
if (Test-Path $DeploymentPath) {
    Write-Host "Applying Kubernetes Deployment manifest to namespace '$Namespace'..." -ForegroundColor Green
    $DeploymentYaml = Get-Content $DeploymentPath -Raw
    $DeploymentYamlResolved = $DeploymentYaml -replace '<your-acr-name>\.azurecr\.io/loganalytics-app:latest', $FullImageName
    
    # Pipe resolved manifest directly to kubectl apply
    $DeploymentYamlResolved | kubectl apply -n $Namespace -f -
}
else {
    Write-Error "Deployment manifest not found at $DeploymentPath."
    exit 1
}

# Step 9: Apply Istio Ingress (if present)
$IngressPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/istio-ingress.yaml"))
if (Test-Path $IngressPath) {
    Write-Host "Applying Istio Ingress manifest to namespace '$Namespace'..." -ForegroundColor Green
    kubectl apply -n $Namespace -f $IngressPath
}

# Step 10: Restart Deployment 
Write-Host "Restarting Deployment rollout in namespace '$Namespace'..." -ForegroundColor Cyan
kubectl rollout restart deployment/loganalytics-app -n $Namespace

# Step 11: Verify Rollout Status
Write-Host "Waiting for deployment rollout to complete..." -ForegroundColor Cyan
kubectl rollout status deployment/loganalytics-app -n $Namespace --timeout=120s

Write-Host ""
Write-Host "=================================================================" -ForegroundColor Green
Write-Host " SUCCESS: Production Application Deployed to AKS Cluster! " -ForegroundColor Green
Write-Host "=================================================================" -ForegroundColor Green
Write-Host "Run 'kubectl get pods -n $Namespace -l app=loganalytics-app' to check pod status."
Write-Host "Run 'kubectl get svc istio-ingressgateway -n istio-system' to check external IP."
