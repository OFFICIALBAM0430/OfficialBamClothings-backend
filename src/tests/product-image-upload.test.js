const { hasValidImageSignature } = require('../middleware/product-image-upload.middleware');

describe('product image signature validation', () => {
  test('accepts JPEG, PNG, and WebP signatures', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const webp = Buffer.from('RIFF0000WEBP');

    expect(hasValidImageSignature(jpeg)).toBe(true);
    expect(hasValidImageSignature(png)).toBe(true);
    expect(hasValidImageSignature(webp)).toBe(true);
  });

  test('rejects unsupported, spoofed, and undersized buffers', () => {
    expect(hasValidImageSignature(Buffer.from('not an image at all'))).toBe(false);
    expect(hasValidImageSignature(Buffer.from('GIF89a........'))).toBe(false);
    expect(hasValidImageSignature(Buffer.from([0xff, 0xd8, 0xff]))).toBe(false);
    expect(hasValidImageSignature(null)).toBe(false);
  });
});
