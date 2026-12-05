'use strict';

const { Op } = require('sequelize');
const { Notification } = require('../models');

const createNotification = async ({ userId, type, title, message, data = {}, dedupeKey = null }) => {
  if (!userId || !type || !title || !message) {
    throw new Error('userId, type, title and message are required to create a notification.');
  }
  const values = {
    user_id: userId,
    type: String(type).slice(0, 60),
    title: String(title).slice(0, 160),
    message: String(message).slice(0, 1000),
    data: data && typeof data === 'object' && !Array.isArray(data) ? data : {},
    dedupe_key: dedupeKey ? String(dedupeKey).slice(0, 180) : null
  };
  if (dedupeKey) {
    const [notification] = await Notification.findOrCreate({
      where: { dedupe_key: values.dedupe_key },
      defaults: values
    });
    return notification;
  }
  return Notification.create(values);
};

const listNotifications = async (userId, { page = 1, limit = 20, unreadOnly = false } = {}) => {
  const parsedPage = Math.max(Number.parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50);
  const where = { user_id: userId };
  if (unreadOnly === true || unreadOnly === 'true') where.read_at = null;

  const [result, unreadCount] = await Promise.all([
    Notification.findAndCountAll({
      where,
      attributes: ['id', 'type', 'title', 'message', 'data', 'read_at', 'created_at'],
      order: [['created_at', 'DESC'], ['id', 'DESC']],
      limit: parsedLimit,
      offset: (parsedPage - 1) * parsedLimit
    }),
    Notification.count({ where: { user_id: userId, read_at: null } })
  ]);

  return {
    page: parsedPage,
    limit: parsedLimit,
    total: result.count,
    total_pages: Math.ceil(result.count / parsedLimit),
    unread_count: unreadCount,
    notifications: result.rows
  };
};

const markNotificationRead = async (userId, notificationId) => {
  const notification = await Notification.findOne({
    where: { id: notificationId, user_id: userId }
  });
  if (!notification) {
    const error = new Error('Notification not found.');
    error.statusCode = 404;
    throw error;
  }
  if (!notification.read_at) {
    notification.read_at = new Date();
    await notification.save();
  }
  return notification;
};

const markAllNotificationsRead = async (userId) => {
  const [updated] = await Notification.update(
    { read_at: new Date() },
    { where: { user_id: userId, read_at: null } }
  );
  return { marked_read: updated };
};

const getUnreadNotificationCount = async (userId) => Notification.count({
  where: { user_id: userId, read_at: { [Op.is]: null } }
});

module.exports = {
  createNotification,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getUnreadNotificationCount
};