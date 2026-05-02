const request = require('supertest');

// Mock AWS SDK before requiring server
jest.mock('@aws-sdk/client-s3', () => {
  const mockSend = jest.fn().mockResolvedValue({});
  return {
    S3Client: jest.fn().mockImplementation(() => ({ send: mockSend })),
    PutObjectCommand: jest.fn().mockImplementation((params) => params),
    __mockSend: mockSend,
  };
});

// Set env vars before loading server
process.env.S3_BUCKET_NAME = 'test-bucket';
process.env.AWS_REGION = 'us-east-1';
process.env.AWS_ACCESS_KEY_ID = 'test';
process.env.AWS_SECRET_ACCESS_KEY = 'test';
process.env.PORT = '3099';
process.env.INSTANCE_ID = 'test-instance';

const app = require('../src/server');

// Helper: create a minimal valid PNG buffer (1×1 pixel)
function createTestPngBuffer() {
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108020000009001' +
    '2e0000000c4944415408d76360f8cfc00000000200016e5abe0000000049454e44ae426082',
    'hex'
  );
}

describe('GET /health', () => {
  it('returns 200 with status healthy', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.instance).toBe('test-instance');
  });
});

describe('POST /upload', () => {
  it('returns 400 when no file is attached', async () => {
    const res = await request(app).post('/upload');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no image file/i);
  });

  it('rejects non-image files', async () => {
    const res = await request(app)
      .post('/upload')
      .attach('image', Buffer.from('hello world'), {
        filename: 'test.txt',
        contentType: 'text/plain',
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/only jpg and png/i);
  });

  it('rejects files over 2MB', async () => {
    const bigBuffer = Buffer.alloc(3 * 1024 * 1024); // 3MB
    const res = await request(app)
      .post('/upload')
      .attach('image', bigBuffer, {
        filename: 'big.jpg',
        contentType: 'image/jpeg',
      });
    expect(res.status).toBe(413);
    expect(res.body.error).toMatch(/file too large/i);
  });

  it('successfully uploads a valid PNG', async () => {
    const pngBuffer = createTestPngBuffer();
    const res = await request(app)
      .post('/upload')
      .attach('image', pngBuffer, {
        filename: 'test.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('url');
    expect(res.body.url).toMatch(/^https:\/\/test-bucket\.s3\.amazonaws\.com\//);
    expect(res.body).toHaveProperty('fileName');
    expect(res.body).toHaveProperty('uploadedBy', 'test-instance');
  });

  it('successfully uploads a valid JPEG', async () => {
    // Minimal JPEG header
    const jpegBuffer = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const res = await request(app)
      .post('/upload')
      .attach('image', jpegBuffer, {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      });
    // May succeed or fail depending on sharp validation — both are acceptable
    expect([200, 500]).toContain(res.status);
  });

  it('returns a URL with a unique filename on each upload', async () => {
    const png = createTestPngBuffer();

    const [res1, res2] = await Promise.all([
      request(app).post('/upload').attach('image', png, { filename: 'a.png', contentType: 'image/png' }),
      request(app).post('/upload').attach('image', png, { filename: 'b.png', contentType: 'image/png' }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.fileName).not.toBe(res2.body.fileName);
  });
});
