require('dotenv').config();

const models = require('../models');
const { sequelize } = require('../config/database');

const expectedModels = [
  'Role',
  'User',
  'Address',
  'Category',
  'Product',
  'ProductVariant',
  'ProductImage',
  'Supplier',
  'SupplierProduct',
  'SupplierPayout',
  'SupplierPayoutDestination',
  'InventoryLocation',
  'Inventory',
  'InventoryMovement',
  'StockReservation',
  'Shipment',
  'ShipmentCheckpoint',
  'MerchantRelease',
  'RefundReconciliationEvent',
  'FinancialAuditLog',
  'FinancialAuditOutbox',
  'Notification',
  'NotificationOutbox',
  'EmailNotificationOutbox',
  'NotificationPreference',
  'WebhookEvent',
  'AdminMfaCredential'
];

const checkModels = async () => {
  try {
    const loadedModels = Object.keys(models);
    const missingModels = expectedModels.filter((name) => !models[name]);

    if (missingModels.length > 0) {
      throw new Error(`Missing Sequelize models: ${missingModels.join(', ')}`);
    }

    const associationChecks = [
      [models.Supplier, 'supplierProducts'],
      [models.Supplier, 'payouts'],
      [models.Supplier, 'payoutDestinations'],
      [models.SupplierPayoutDestination, 'supplier'],
      [models.SupplierPayout, 'requestingAdmin'],
      [models.SupplierPayout, 'approvingAdmin'],
      [models.SupplierPayout, 'rejectingAdmin'],
      [models.Order, 'supplierPayouts'],
      [models.Supplier, 'locations'],
      [models.ProductVariant, 'inventoryRecords'],
      [models.Inventory, 'movements'],
      [models.Inventory, 'reservations'],
      [models.Order, 'shipments'],
      [models.Shipment, 'checkpoints'],
      [models.Refund, 'reconciliationEvents'],
      [models.RefundReconciliationEvent, 'admin'],
      [models.User, 'financialAuditLogs'],
      [models.FinancialAuditLog, 'admin'],
      [models.User, 'notifications'],
      [models.Notification, 'user'],
      [models.User, 'notificationOutboxEvents'],
      [models.NotificationOutbox, 'user'],
      [models.User, 'emailNotificationOutboxEvents'],
      [models.EmailNotificationOutbox, 'user'],
      [models.User, 'notificationPreferences'],
      [models.NotificationPreference, 'user'],
      [models.User, 'adminMfaCredential'],
      [models.AdminMfaCredential, 'user'],
      [models.User, 'authSessions'],
      [models.AuthSession, 'user']
    ];

    const missingAssociations = associationChecks
      .filter(([model, association]) => !model.associations[association])
      .map(([model, association]) => `${model.name}.${association}`);

    if (missingAssociations.length > 0) {
      throw new Error(
        `Missing model associations: ${missingAssociations.join(', ')}`
      );
    }

    await sequelize.authenticate();

    console.log('Database connection successful');
    console.log(`Loaded and registered ${loadedModels.length} Sequelize models:`);

    loadedModels.forEach((modelName) => {
      console.log(`- ${modelName}`);
    });

    console.log('Required inventory, order, shipment, refund reconciliation and supplier payout associations are registered');
    console.log('All model checks passed');
  } catch (error) {
    console.error('Model check failed:', error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
};

checkModels();
