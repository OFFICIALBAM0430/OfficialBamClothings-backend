'use strict';

const express = require('express');
const { authenticate } = require('../middleware/auth.middleware');
const controller = require('../controllers/notification.controller');

const router = express.Router();
router.use(authenticate);
router.get('/', controller.list);
router.get('/unread-count', controller.unreadCount);
router.patch('/read-all', controller.markAllRead);
router.patch('/:notificationId/read', controller.markRead);

module.exports = router;