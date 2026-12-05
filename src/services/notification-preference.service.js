'use strict';

const { NotificationPreference } = require('../models');

const DEFAULT_PREFERENCES = Object.freeze({ email_shipping_updates: true });

const getNotificationPreferences = async (userId) => {
  const [preferences] = await NotificationPreference.findOrCreate({
    where: { user_id: userId },
    defaults: { user_id: userId, ...DEFAULT_PREFERENCES }
  });
  return {
    email_shipping_updates: preferences.email_shipping_updates,
    essential_transactional_emails: true
  };
};

const updateNotificationPreferences = async (userId, updates) => {
  updates = updates && typeof updates === 'object' && !Array.isArray(updates) ? updates : {};
  const allowed = {};
  const unsupported = Object.keys(updates || {}).filter((key) => key !== 'email_shipping_updates');
  if (unsupported.length > 0) {
    const error = new Error('One or more notification preference fields are not supported.');
    error.statusCode = 400;
    throw error;
  }
  if (Object.prototype.hasOwnProperty.call(updates, 'email_shipping_updates')) {
    if (typeof updates.email_shipping_updates !== 'boolean') {
      const error = new Error('email_shipping_updates must be a boolean.');
      error.statusCode = 400;
      throw error;
    }
    allowed.email_shipping_updates = updates.email_shipping_updates;
  }
  if (Object.keys(allowed).length === 0) {
    const error = new Error('Provide at least one supported notification preference.');
    error.statusCode = 400;
    throw error;
  }
  const [preferences] = await NotificationPreference.findOrCreate({
    where: { user_id: userId },
    defaults: { user_id: userId, ...DEFAULT_PREFERENCES }
  });
  await preferences.update(allowed);
  return {
    email_shipping_updates: preferences.email_shipping_updates,
    essential_transactional_emails: true
  };
};

module.exports = { getNotificationPreferences, updateNotificationPreferences };
