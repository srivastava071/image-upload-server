require('dotenv').config();


const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const sharp = require('sharp');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3001;
const INSTANCE_ID = process.env.INSTANCE_ID || `instance-${PORT}`;

// AWS S3 Client
const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const BUCKET_NAME = process.env.S3_BUCKET_NAME;
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB

// Multer configuration — memory storage for direct S3 upload
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/jpg'];
    const allowedExtensions = ['.jpg', '.jpeg', '.png'];
    const ext = path.extname(file.originalname).toLowerCase();

    if (allowedMimeTypes.includes(file.mimetype) && allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG and PNG image files are allowed'), false);
    }
  },
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    instance: INSTANCE_ID,
    port: PORT,
    timestamp: new Date().toISOString(),
  });
});

// Upload endpoint
app.post('/upload', upload.single('image'), async (req, res) => {
  console.log(`[${INSTANCE_ID}] Received upload request at ${new Date().toISOString()}`);

  if (!req.file) {
    return res.status(400).json({ error: 'No image file provided' });
  }

  if (!BUCKET_NAME) {
    return res.status(500).json({ error: 'S3 bucket not configured' });
  }

  try {
    // Optional: resize image before upload (bonus feature)
    let imageBuffer = req.file.buffer;
    const shouldResize = process.env.ENABLE_RESIZE === 'true';

    if (shouldResize) {
      imageBuffer = await sharp(req.file.buffer)
        .resize({ width: 1920, height: 1080, fit: 'inside', withoutEnlargement: true })
        .toBuffer();
      console.log(`[${INSTANCE_ID}] Image resized`);
    }

    // Generate unique filename
    const timestamp = Date.now();
    const uniqueId = uuidv4();
    const ext = path.extname(req.file.originalname).toLowerCase();
    const fileName = `uploads/${timestamp}-${uniqueId}${ext}`;

    // Upload to S3
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: fileName,
      Body: imageBuffer,
      ContentType: req.file.mimetype,
      Metadata: {
        originalName: req.file.originalname,
        uploadedBy: INSTANCE_ID,
        uploadedAt: new Date().toISOString(),
      },
    });

    await s3Client.send(command);

    const imageUrl = `https://${BUCKET_NAME}.s3.amazonaws.com/${fileName}`;

    console.log(`[${INSTANCE_ID}] Successfully uploaded: ${fileName}`);

    return res.status(200).json({
      url: imageUrl,
      fileName,
      size: req.file.size,
      mimeType: req.file.mimetype,
      uploadedBy: INSTANCE_ID,
    });
  } catch (err) {
    console.error(`[${INSTANCE_ID}] Upload error:`, err.message);
    return res.status(500).json({ error: 'Failed to upload image', details: err.message });
  }
});

// Multer error handler
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File too large. Maximum size is 2MB' });
  }
  if (err.message) {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[${INSTANCE_ID}] Server running on port ${PORT}`);
  });
}

module.exports = app;
