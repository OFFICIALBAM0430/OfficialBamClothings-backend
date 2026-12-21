const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const { parseTrustProxy } = require('./config/trust-proxy');
const { createRateLimiter } = require('./middleware/rate-limit');
const healthRoutes = require('./routes/health.routes');
const authRoutes = require('./routes/auth.routes');
const adminMfaRoutes = require('./routes/admin-mfa.routes');
const supplierRoutes = require('./routes/supplier.routes');
const inventoryRoutes = require('./routes/inventory.routes');
const adminRoutes = require('./routes/admin.routes');
const catalogueRoutes = require('./routes/catalogue.routes');
const cartRoutes = require('./routes/cart.routes');
const addressRoutes = require('./routes/address.routes');
const shippingRoutes = require('./routes/shipping.routes');
const orderRoutes = require('./routes/order.routes');
const paymentRoutes = require('./routes/payment.routes');
const paymentController = require('./controllers/payment.controller');
const refundRoutes = require('./routes/refund.routes');
const merchantReleaseRoutes = require('./routes/merchant-release.routes');
const shipmentRoutes = require('./routes/shipment.routes');
const shipmentController = require('./controllers/shipment.controller');
const financialReconciliationRoutes = require('./routes/financial-reconciliation.routes');
const supplierPayoutRoutes = require('./routes/supplier-payout.routes');
const notificationRoutes = require('./routes/notification.routes');
const wishlistRoutes = require('./routes/wishlist.routes');
const couponRoutes = require('./routes/coupon.routes');
const aiAssistantRoutes = require('./routes/ai-assistant.routes');
const app = express();
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
if (trustProxy !== false) app.set('trust proxy', trustProxy);
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));
// Paystack signature validation requires the exact raw request bytes. This must run before JSON parsing.
app.post('/api/v1/webhooks/paystack', express.raw({ type: 'application/json', limit: '1mb' }), paymentController.webhook);
app.post('/api/v1/webhooks/aftership', express.raw({ type: 'application/json', limit: '2mb' }), shipmentController.webhook);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}
const apiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  prefix: 'api',
  message: 'Too many requests. Please try again later.'
});
// Keep the platform health check independent of database-backed API rate limiting.
app.use('/api/v1/health', healthRoutes);
app.use('/api', apiLimiter);
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Welcome to OfficialBamClothings API'
  });
});
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/admin/mfa', adminMfaRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/suppliers', supplierRoutes);
app.use('/api/v1/inventory', inventoryRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/catalogue', catalogueRoutes);
app.use('/api/v1/cart', cartRoutes);
app.use('/api/v1/wishlist', wishlistRoutes);
app.use('/api/v1/coupons', couponRoutes);
app.use('/api/v1/ai-assistant', aiAssistantRoutes);
app.use('/api/v1/addresses', addressRoutes);
app.use('/api/v1/shipping', shippingRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/payments', paymentRoutes);
app.use('/api/v1/refunds', refundRoutes);
app.use('/api/v1/merchant-releases', merchantReleaseRoutes);
app.use('/api/v1/shipping', shipmentRoutes);
app.use('/api/v1/financial-reconciliation', financialReconciliationRoutes);
app.use('/api/v1/supplier-payouts', supplierPayoutRoutes);
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (statusCode >= 500) console.error('API error:', error);
  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? 'An unexpected server error occurred.' : error.message
  });
});
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});
module.exports = app;