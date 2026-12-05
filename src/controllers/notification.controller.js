'use strict';

const service = require('../services/notification.service');

const list = async (req, res, next) => {
  try {
    const data = await service.listNotifications(req.user.id, {
      page: req.query.page,
      limit: req.query.limit,
      unreadOnly: req.query.unread_only
    });
    return res.status(200).json({ success: true, data });
  } catch (error) { return next(error); }
};

const markRead = async (req, res, next) => {
  try {
    const notification = await service.markNotificationRead(req.user.id, req.params.notificationId);
    return res.status(200).json({ success: true, message: 'Notification marked as read.', data: notification });
  } catch (error) { return next(error); }
};

const markAllRead = async (req, res, next) => {
  try {
    const data = await service.markAllNotificationsRead(req.user.id);
    return res.status(200).json({ success: true, message: 'All notifications marked as read.', data });
  } catch (error) { return next(error); }
};

const unreadCount = async (req, res, next) => {
  try {
    const count = await service.getUnreadNotificationCount(req.user.id);
    return res.status(200).json({ success: true, data: { unread_count: count } });
  } catch (error) { return next(error); }
};

module.exports = { list, markRead, markAllRead, unreadCount };