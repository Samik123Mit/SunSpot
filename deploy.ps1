# SunSpot one-click deploy for Windows PowerShell.
# Prereqs: AWS CLI v2, SAM CLI, Python 3.12, Node 20+, Git, and `aws configure` already done (region us-east-1).
# Run from the repo root:   powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Email you@example.com
param(
  [string]$Email = "",
  [string]$Stack = "sunspot",
  [string]$Region = "",
  [string]$ModelId = "",
  [string]$AppName = "SunSpot",
  [switch]$FrontendOnly
)
$ErrorActionPreference = "Stop"
function Step($m) { Write-Host "`n==> $m" -ForegroundColor Yellow }
function Need($cmd, $hint) { if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { throw "$cmd not found. Install: $hint" } }

if (-not $Region) { $Region = (aws configure get region) }
if (-not $Region) { throw "No region. Find your project's home region at settings.aws.com > Projects > your project > Additional info, then run: aws configure set region <region>" }
if (-not $ModelId) {
  if ($Region -like "us-*") { $ModelId = "us.amazon.nova-pro-v1:0" }
  elseif ($Region -like "eu-*") { $ModelId = "eu.amazon.nova-pro-v1:0" }
  elseif ($Region -like "ap-*") { $ModelId = "apac.amazon.nova-pro-v1:0" }
  else { $ModelId = "global.amazon.nova-2-lite-v1:0" }
}
Write-Host "Region: $Region   Bedrock model: $ModelId"
Step "Checking tools"
Need aws "winget install Amazon.AWSCLI"
Need sam "winget install Amazon.SAM-CLI"
Need node "winget install OpenJS.NodeJS.LTS"
Need npm "comes with Node"
$py = (Get-Command py -ErrorAction SilentlyContinue)
if ($py) { $v = & py -3.12 --version 2>$null }
if (-not $v) { Write-Host "Python 3.12 not found via 'py -3.12'. SAM may fail; install with: winget install Python.Python.3.12" -ForegroundColor Red }
else {
  # SAM needs python3.12 first on PATH for the python3.12 Lambda runtime
  $p312 = & py -3.12 -c "import sys,os;print(os.path.dirname(sys.executable))"
  $env:PATH = "$p312;$p312\Scripts;" + $env:PATH
  Write-Host "Using Python 3.12 at $p312"
}
$who = aws sts get-caller-identity --output json | ConvertFrom-Json
Write-Host "AWS account $($who.Account) as $($who.Arn)"
aws lambda list-functions --max-items 1 --region $Region --output json 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Lambda is blocked in $Region (service control policy). Use your project's home region: settings.aws.com > Projects > your project > Additional info > Region, then: aws configure set region <that-region>" }

if (-not $FrontendOnly) {
Step "Building backend (SAM)"
Push-Location backend
sam build
if ($LASTEXITCODE -ne 0) { throw "sam build failed. If it says python3.12 not found, install Python 3.12 and reopen PowerShell, or install Docker and run: sam build --use-container" }

Step "Deploying backend stack '$Stack' to $Region"
$params = "ModelId=$ModelId"
if ($Email) { $params += " AlertEmail=$Email" }
sam deploy --stack-name $Stack --region $Region --resolve-s3 --capabilities CAPABILITY_IAM `
  --no-confirm-changeset --no-fail-on-empty-changeset --parameter-overrides $params
if ($LASTEXITCODE -ne 0) { throw "sam deploy failed (see the error above)" }
$outs = aws cloudformation describe-stacks --stack-name $Stack --region $Region --query "Stacks[0].Outputs" --output json | ConvertFrom-Json
$api = ($outs | Where-Object OutputKey -eq "ApiUrl").OutputValue
$pre = ($outs | Where-Object OutputKey -eq "PrecomputeFunctionName").OutputValue
Pop-Location
Write-Host "API: $api" -ForegroundColor Green

Step "Precomputing today's sun-hours heat map"
aws lambda invoke --function-name $pre --region $Region "$env:TEMP\sunspot-pre.json" | Out-Null
Get-Content "$env:TEMP\sunspot-pre.json"

Step "Smoke tests"
Invoke-RestMethod "$api/health" | ConvertTo-Json -Compress
$agent = Invoke-RestMethod -Method Post -Uri "$api/agent" -ContentType "application/json" -Body '{"message":"sunny spot 2pm to 4pm within 10 min","lat":26.1925,"lng":91.6965}'
Write-Host "Agent engine: $($agent.engine)  reply: $($agent.reply)"
if ($agent.engine -ne "bedrock") { Write-Host "Agent used the fallback. Enable 'Amazon Nova Pro' in Bedrock console > Model access ($Region), then retry." -ForegroundColor Red }

} else {
  $outs = aws cloudformation describe-stacks --stack-name $Stack --region $Region --query "Stacks[0].Outputs" --output json | ConvertFrom-Json
  $api = ($outs | Where-Object OutputKey -eq "ApiUrl").OutputValue
  Write-Host "Frontend only. API: $api"
}

Step "Building frontend"
Push-Location frontend
$pool = ($outs | Where-Object OutputKey -eq "UserPoolId").OutputValue
$client = ($outs | Where-Object OutputKey -eq "UserPoolClientId").OutputValue
if (-not $pool) { Write-Host "No Cognito outputs yet: sign-in stays off. Run without -FrontendOnly once to create it." -ForegroundColor Yellow }
@("VITE_API_URL=$api", "VITE_USER_POOL_ID=$pool", "VITE_USER_POOL_CLIENT_ID=$client") | Out-File -Encoding ascii .env
npm ci
npm run build
if ($LASTEXITCODE -ne 0) { throw "frontend build failed" }
$zip = "$env:TEMP\sunspot-dist.zip"
if (Test-Path $zip) { Remove-Item $zip }
# Zip with forward-slash entry names (Compress-Archive on Windows PowerShell writes backslashes, which Amplify serves as 404)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path dist).Path
$za = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
Get-ChildItem $root -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
  [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($za, $_.FullName, $rel) | Out-Null
}
$za.Dispose()
Pop-Location

Step "Publishing to AWS Amplify Hosting"
$appId = aws amplify list-apps --region $Region --query "apps[?name=='$AppName'].appId | [0]" --output text
if (-not $appId -or $appId -eq "None") {
  $appId = aws amplify create-app --name $AppName --region $Region --query "app.appId" --output text
  aws amplify create-branch --app-id $appId --branch-name main --region $Region | Out-Null
}
$dep = aws amplify create-deployment --app-id $appId --branch-name main --region $Region --output json | ConvertFrom-Json
Invoke-RestMethod -Method Put -Uri $dep.zipUploadUrl -InFile $zip -ContentType "application/zip" | Out-Null
aws amplify start-deployment --app-id $appId --branch-name main --job-id $dep.jobId --region $Region | Out-Null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 5
  $st = aws amplify get-job --app-id $appId --branch-name main --job-id $dep.jobId --region $Region --query "job.summary.status" --output text
  Write-Host "  Amplify: $st"
  if ($st -eq "SUCCEED" -or $st -eq "FAILED") { break }
}
$url = "https://main.$appId.amplifyapp.com"
Write-Host "`nDONE. Live app: $url" -ForegroundColor Green
Write-Host "API: $api"
Write-Host "Open the link on both phones. Badge should say 'AWS live'."
