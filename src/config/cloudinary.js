'use strict';

const cloudinary = require('cloudinary').v2;
const { Readable } = require('stream');

const getCloudinary = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    const error = new Error('Cloudinary image storage is not configured.');
    error.statusCode = 503;
    throw error;
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true
  });

  return cloudinary;
};

const uploadImageBuffer = (buffer, options = {}) => new Promise((resolve, reject) => {
  let uploader;
  try {
    uploader = getCloudinary().uploader;
  } catch (error) {
    reject(error);
    return;
  }

  const uploadStream = uploader.upload_stream({
    resource_type: 'image',
    allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    transformation: [
      { width: 2000, height: 2000, crop: 'limit' },
      { quality: 'auto:good', fetch_format: 'auto' }
    ],
    ...options
  }, (error, result) => {
    if (error) return reject(error);
    return resolve(result);
  });

  Readable.from(buffer).pipe(uploadStream);
});

const deleteImage = async (publicId) => {
  if (!publicId) return null;
  return getCloudinary().uploader.destroy(publicId, {
    resource_type: 'image',
    invalidate: true
  });
};

module.exports = { uploadImageBuffer, deleteImage };
