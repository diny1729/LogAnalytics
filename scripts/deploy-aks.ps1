param (
    [string]$ResourceGroup = "",
    [string]$ClusterName = "",
    [string]$ConfigFile = "../aks/deploy-config.json"
)

$ErrorActionPreference = "Stop"

# Detect host OS (Windows VM vs Linux VM)
$CurrentOS = if ($PSVersionTable.Platform) { $PSVersionTable.Platform } elseif ($IsLinux) { "Linux" } else { "Windows" }
Write-Host "Detected Execution Host: $CurrentOS VM (PowerShell $($PSVersionTable.PSVersion))" -ForegroundColor Cyan

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ResolvedConfigFile = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir $ConfigFile))

$SubscriptionId = ""
$FullImageName = ""

# Load config if file exists and parameters are empty or default
if (Test-Path $ResolvedConfigFile) {
    $Config = Get-Content $ResolvedConfigFile | ConvertFrom-Json
    if (-not $ResourceGroup -or $ResourceGroup -like "*<*") {
        $ResourceGroup = $Config.ResourceGroup
    }
    if (-not $ClusterName -or $ClusterName -like "*<*") {
        $ClusterName = $Config.ClusterName
    }
    if ($Config.SubscriptionId -and $Config.SubscriptionId -notlike "*<*") {
        $SubscriptionId = $Config.SubscriptionId
    }
    if ($Config.AcrName -and $Config.AcrName -notlike "*<*") {
        $ImgName = if ($Config.ImageName) { $Config.ImageName } else { "loganalytics-app" }
        $ImgTag = if ($Config.ImageTag) { $Config.ImageTag } else { "latest" }
        $FullImageName = "$($Config.AcrName).azurecr.io/${ImgName}:${ImgTag}"
    }
}

if (-not $ResourceGroup -or $ResourceGroup -like "*<*" -or -not $ClusterName -or $ClusterName -like "*<*") {
    Write-Error "Please specify valid -ResourceGroup and -ClusterName parameters or configure aks/deploy-config.json."
    exit 1
}

if ($SubscriptionId) {
    Write-Host "Setting Azure Subscription context: $SubscriptionId..." -ForegroundColor Cyan
    az account set --subscription $SubscriptionId
}

Write-Host "Getting AKS credentials for cluster: $ClusterName in resource group: $ResourceGroup..." -ForegroundColor Cyan
az aks get-credentials --resource-group $ResourceGroup --name $ClusterName --overwrite-existing

$SecretPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/secret.yaml"))
if (Test-Path $SecretPath) {
    Write-Host "Applying Kubernetes Secrets from $SecretPath..." -ForegroundColor Green
    kubectl apply -f $SecretPath
}

$RedisPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/redis-deployment.yaml"))
if (Test-Path $RedisPath) {
    Write-Host "Applying Redis Deployment and Service from $RedisPath..." -ForegroundColor Green
    kubectl apply -f $RedisPath
}

$DeploymentPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/deployment.yaml"))
if (Test-Path $DeploymentPath) {
    Write-Host "Applying Kubernetes Deployment..." -ForegroundColor Green
    if ($FullImageName) {
        $DeploymentYaml = Get-Content $DeploymentPath -Raw
        $DeploymentYamlResolved = $DeploymentYaml -replace '<your-acr-name>\.azurecr\.io/loganalytics-app:latest', $FullImageName
        $DeploymentYamlResolved | kubectl apply -f -
    } else {
        kubectl apply -f $DeploymentPath
    }
}

$IngressPath = [System.IO.Path]::GetFullPath((Join-Path $ScriptDir "../aks/istio-ingress.yaml"))
if (Test-Path $IngressPath) {
    Write-Host "Applying Istio Ingress configuration..." -ForegroundColor Green
    kubectl apply -f $IngressPath
}

Write-Host "Restarting Deployment rollout..." -ForegroundColor Cyan
kubectl rollout restart deployment/loganalytics-app
kubectl rollout status deployment/loganalytics-app --timeout=60s

Write-Host "Deployment applied successfully!" -ForegroundColor Green
Write-Host "Run 'kubectl get pods -l app=loganalytics-app' to check pod status."
Write-Host "Run 'kubectl get svc istio-ingressgateway -n istio-system' to get the external IP for your domain."
