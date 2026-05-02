# 📦 Scalable Image Upload Server

A production-grade image upload backend using **Node.js**, **NGINX** load balancing, and **AWS S3** — with no database required.

```
curl -X POST http://localhost/upload \
  -F "image=@photo.jpg"
→ { "url": "https://my-bucket.s3.amazonaws.com/uploads/1714000000000-uuid.jpg" }
```

---

## Architecture

```
Client
  │
  ▼
NGINX :80  (round-robin load balancer)
  ├──▶ Node.js Instance 1  :3001
  └──▶ Node.js Instance 2  :3002
            │
            ▼
         AWS S3
```

- **NGINX** distributes requests in round-robin order
- Each **Node.js** instance handles validation and S3 upload independently
- No shared state, no database — fully stateless and horizontally scalable

---

## Features

| Feature | Details |
|---|---|
| `POST /upload` | Accept JPG/PNG via multipart/form-data |
| File validation | MIME type + extension check, max 2 MB |
| Unique naming | `uploads/<timestamp>-<uuid>.<ext>` |
| Load balancing | NGINX round-robin across 2 instances |
| Instance logging | Each response includes `uploadedBy` field |
| Health check | `GET /health` on every instance |
| Image resizing | Optional: resize to 1920×1080 before upload |
| Dockerised | Full `docker-compose.yml` for one-command startup |
| CI pipeline | GitHub Actions — lint + test + Docker build |

---

## Prerequisites

- Node.js ≥ 18
- NGINX (for local non-Docker setup)
- AWS account with S3 bucket
- Docker & Docker Compose (optional, for containerised setup)

---

## Setup

### 1. Clone & install

```bash
git clone https://github.com/your-username/image-upload-server.git
cd image-upload-server
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

```env
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=your-secret
AWS_REGION=us-east-1
S3_BUCKET_NAME=my-upload-bucket
```

### 3. Create S3 bucket

In the AWS Console (or CLI):

```bash
aws s3 mb s3://my-upload-bucket --region us-east-1
```

Make sure the IAM user has `s3:PutObject` permission on the bucket.

---

## Running Multiple Instances

### Option A — npm scripts (local)

```bash
# Terminal 1
npm run start:3001

# Terminal 2
npm run start:3002

# Or both at once:
npm run start:all
```

### Option B — manual

```bash
PORT=3001 INSTANCE_ID=instance-1 node src/server.js &
PORT=3002 INSTANCE_ID=instance-2 node src/server.js &
```

---

## NGINX Configuration

### Local (non-Docker) setup

Copy `nginx/nginx.conf` to your NGINX config directory:

```bash
# Linux
sudo cp nginx/nginx.conf /etc/nginx/sites-available/image-upload
sudo ln -s /etc/nginx/sites-available/image-upload /etc/nginx/sites-enabled/
sudo nginx -t          # validate config
sudo nginx -s reload   # apply changes
```

**`nginx/nginx.conf` explained:**

```nginx
upstream image_upload_backend {
    # Default strategy = round-robin (no extra keyword needed)
    server localhost:3001;
    server localhost:3002;
    keepalive 32;            # reuse connections for performance
}

server {
    listen 80;
    client_max_body_size 3M; # must be ≥ backend limit (2MB + headers)

    location / {
        proxy_pass http://image_upload_backend;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header Connection "";  # required for keepalive
    }
}
```

Requests cycle: instance-1 → instance-2 → instance-1 → …

---

## Docker Setup (Bonus)

One command starts everything — NGINX + 2 backend instances:

```bash
# Build and start
docker-compose up --build

# In background
docker-compose up -d --build

# View logs from both instances
docker-compose logs -f server1 server2

# Stop
docker-compose down
```

Docker Compose sets `INSTANCE_ID=instance-1/2` automatically, so logs clearly show which server handled each request.

---

## API Reference

### `POST /upload`

Upload a JPG or PNG image.

**Request**

```
Content-Type: multipart/form-data
Field:        image  (file)
```

**Constraints**
- File types: `image/jpeg`, `image/png`
- Max size: 2 MB

**Success response (200)**

```json
{
  "url": "https://my-bucket.s3.amazonaws.com/uploads/1714000000000-3f2a...jpg",
  "fileName": "uploads/1714000000000-3f2a...jpg",
  "size": 145632,
  "mimeType": "image/jpeg",
  "uploadedBy": "instance-1"
}
```

**Error responses**

| Status | Cause |
|---|---|
| 400 | No file / wrong file type |
| 413 | File exceeds 2 MB |
| 500 | S3 upload failure |

---

### `GET /health`

```json
{
  "status": "healthy",
  "instance": "instance-1",
  "port": 3001,
  "timestamp": "2024-10-01T12:00:00.000Z"
}
```

---

## Sample Requests

### curl

```bash
# Upload via NGINX (port 80)
curl -X POST http://localhost/upload \
  -F "image=@/path/to/photo.jpg"

# Upload directly to instance 1
curl -X POST http://localhost:3001/upload \
  -F "image=@/path/to/photo.png"

# Health check
curl http://localhost/health
```

### Postman

1. Method: `POST`
2. URL: `http://localhost/upload`
3. Body → `form-data`
4. Key: `image` (type: **File**)
5. Value: select your JPG/PNG

---

## Verifying Load Balancing

Run several uploads and watch the logs:

```bash
# Watch both instances
docker-compose logs -f server1 server2

# Or (local)
# Both terminals show request logs — they alternate between instances
```

Each response includes `"uploadedBy": "instance-1"` or `"instance-2"`, proving round-robin distribution.

---

## GitHub Actions CI Pipeline

**File:** `.github/workflows/ci.yml`

### Triggers

```yaml
on:
  push:            # every branch push
  pull_request:    # every PR
```

### Jobs

| Job | Steps |
|---|---|
| `lint-and-test` | Checkout → Install deps → ESLint → Jest → Smoke test |
| `docker-build` | Build Docker image → Run container → Health check |

### What causes a pipeline failure?

- ESLint errors
- Any failing Jest test
- Server fails to start on port 3001
- Docker image fails to build
- Docker container health check fails

### Matrix

The test job runs on **Node 18 and Node 20** in parallel to catch version-specific issues.

---

## Image Resizing (Bonus)

Enable automatic resize to 1920×1080 (preserving aspect ratio, never upscaling):

```env
ENABLE_RESIZE=true
```

This uses [sharp](https://sharp.pixelplumbing.com/) to resize in-memory before uploading to S3, reducing storage and bandwidth costs.

---

## Running Tests

```bash
npm test
```

Tests cover:
- Health check endpoint
- Missing file → 400
- Invalid file type → 400
- File too large → 413
- Valid PNG upload → 200 + S3 URL
- Unique filenames across concurrent uploads

AWS SDK is mocked — no real credentials needed for tests.

---

## Project Structure

```
image-upload-server/
├── src/
│   └── server.js              # Express app (upload endpoint, health check)
├── tests/
│   └── server.test.js         # Jest test suite
├── nginx/
│   ├── nginx.conf             # Local NGINX config
│   └── docker-nginx.conf      # Docker Compose NGINX config
├── .github/
│   └── workflows/
│       └── ci.yml             # GitHub Actions pipeline
├── Dockerfile                 # Multi-stage Node.js image
├── docker-compose.yml         # NGINX + 2 instances
├── .env.example               # Environment variable template
├── .eslintrc.js               # ESLint rules
└── package.json
```

---

## EC2 Deployment (Bonus)

```bash
# On your EC2 instance (Amazon Linux 2 / Ubuntu):
sudo yum install docker git -y          # or apt-get
sudo systemctl start docker
sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-$(uname -s)-$(uname -m)" \
  -o /usr/local/bin/docker-compose
sudo chmod +x /usr/local/bin/docker-compose

git clone https://github.com/your-username/image-upload-server.git
cd image-upload-server
cp .env.example .env   # fill in your AWS credentials
sudo docker-compose up -d --build
```

Make sure port 80 is open in your EC2 security group.
