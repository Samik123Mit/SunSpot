# Deploy SunSpot on AWS (~15 min)

## 0. Prerequisites
- AWS account with credits, and the AWS CLI configured (`aws configure`)
- AWS SAM CLI (`pip install aws-sam-cli` or the installer)
- **Either** Docker (for `--use-container`) **or** Python 3.12 on your PATH
- Node 20+
- Region: **us-east-1** recommended (the `us.amazon.nova-pro-v1:0` inference profile)

## 1. Bedrock model access
Console → Amazon Bedrock → Model access → make sure **Amazon Nova Pro** is enabled (Nova models are usually on by default). To use another model, pass `ModelId` at deploy time (e.g. a Claude inference-profile id).

## 2. Backend
```bash
cd backend
sam build --use-container        # or: sam build   (needs python3.12)
sam deploy --guided
#   Stack name: sunspot
#   Region: us-east-1
#   ModelId: [enter for default]
#   AlertEmail: you@example.com   (confirm the SNS email)
#   Allow SAM to create IAM roles: Y
#   ApiFunction / AgentFunction has no authentication: y   (public demo API)
```
Copy the `ApiUrl` output.

Precompute today's heat map once (afterwards it runs nightly at 00:05 IST):
```bash
aws lambda invoke --function-name <PrecomputeFunctionName output> /dev/stdout
```
Smoke test:
```bash
curl "$API/health"
curl "$API/sun?lat=26.1925&lng=91.6965"
curl -X POST "$API/agent" -H 'content-type: application/json' -d '{"message":"sunny spot 2pm to 4pm within 10 min","lat":26.1925,"lng":91.6965}'
```

## 3. Frontend → Amplify Hosting
```bash
cd frontend
echo "VITE_API_URL=<ApiUrl>" > .env
npm ci && npm run build
cd dist && zip -r ../sunspot-dist.zip . && cd ..
```
Amplify console → **Create new app** → **Deploy without Git** → upload `sunspot-dist.zip`. You get an HTTPS URL, which the camera scan and motion sensors require.

*(Git option: connect the repo, app root `frontend`, env var `VITE_API_URL`. `amplify.yml` is included.)*

## 4. Check it
- The badge top-right should say **AWS live**.
- Ask tab: the reply footer should show `Bedrock · us.amazon.nova-pro-v1:0`. If it shows `fallback (...)`, check model access/region in CloudWatch logs of AgentFunction.
- Set an alert 1–2 min ahead from the map. It should fire (toast + browser notification + SNS email).

## Costs / cleanup
Expect a few dollars for the whole hackathon. Remove everything with `sam delete --stack-name sunspot`.
