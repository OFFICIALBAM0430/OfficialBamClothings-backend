const { Op, literal, fn, col } = require('sequelize');
const { sequelize } = require('../config/database');
const { User, Role, Product, Supplier, Inventory, AuthSession, Order } = require('../models');

const dashboard = async (req, res, next) => {
  try {
    const [
      totalUsers,
      activeUsers,
      pendingUsers,
      totalProducts,
      activeSuppliers,
      inventoryRecords,
      lowStockRecords,
      totalOrders,
      pendingOrders,
      paidRevenueByCurrency
    ] = await Promise.all([
      User.count(),
      User.count({ where: { status: 'ACTIVE' } }),
      User.count({ where: { status: 'PENDING_VERIFICATION' } }),
      Product.count(),
      Supplier.count({ where: { status: 'ACTIVE' } }),
      Inventory.count(),
      Inventory.count({
        where: literal('"quantity_on_hand" - "quantity_reserved" <= "reorder_level"')
      }),
      Order.count(),
      Order.count({ where: { order_status: 'PENDING_PAYMENT' } }),
      Order.findAll({
        attributes: ['currency_code', [fn('SUM', col('total_minor')), 'total_minor']],
        where: { payment_status: 'PAID' },
        group: ['currency_code'],
        raw: true
      })
    ]);

    return res.status(200).json({
      success: true,
      data: {
        users: { total: totalUsers, active: activeUsers, pendingVerification: pendingUsers },
        products: { total: totalProducts },
        suppliers: { active: activeSuppliers },
        inventory: { records: inventoryRecords, lowStockRecords },
        orders: { total: totalOrders, pendingPayment: pendingOrders },
        revenue: paidRevenueByCurrency.map((row) => ({ currency_code: row.currency_code, total_minor: Number(row.total_minor || 0) }))
      }
    });
  } catch (error) { return next(error); }
};

const listUsers = async (req, res, next) => {
  try {
    const page = Math.max(Number.parseInt(req.adminQuery.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.adminQuery.limit, 10) || 20, 1), 100);
    const where = {};
    if (req.adminQuery.status) where.status = req.adminQuery.status;
    if (req.adminQuery.role) {
      const role = await Role.findOne({ where: { name: req.adminQuery.role.toUpperCase() } });
      if (!role) return res.status(200).json({ success: true, data: [], pagination: { page, limit, total: 0, pages: 0 } });
      where.role_id = role.id;
    }
    if (req.adminQuery.search) {
      const search = req.adminQuery.search.trim();
      where[Op.or] = [
        { first_name: { [Op.iLike]: `%${search}%` } },
        { last_name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } }
      ];
    }

    const { rows, count } = await User.findAndCountAll({
      where,
      attributes: ['id', 'first_name', 'last_name', 'email', 'phone', 'status', 'email_verified_at', 'last_login_at', 'created_at'],
      include: [{ model: Role, as: 'role', attributes: ['name'] }],
      order: [['created_at', 'DESC']],
      limit,
      offset: (page - 1) * limit
    });

    return res.status(200).json({
      success: true,
      data: rows,
      pagination: { page, limit, total: count, pages: Math.ceil(count / limit) }
    });
  } catch (error) { return next(error); }
};

const getUser = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.userId, {
      attributes: ['id', 'first_name', 'last_name', 'email', 'phone', 'status', 'email_verified_at', 'last_login_at', 'created_at', 'updated_at'],
      include: [
        { model: Role, as: 'role', attributes: ['name'] },
        { association: 'addresses' }
      ]
    });
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
    return res.status(200).json({ success: true, data: user });
  } catch (error) { return next(error); }
};

const updateUserStatus = async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const user = await User.findByPk(req.params.userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
      include: [{ model: Role, as: 'role', attributes: ['name'] }]
    });
    if (!user) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    if (String(user.id) === String(req.user.id)) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'You cannot change your own account status here.' });
    }
    if (user.role && ['ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role.name)) {
      await transaction.rollback();
      return res.status(403).json({ success: false, message: 'Admin accounts cannot be managed through customer account controls.' });
    }
    if (req.body.status === 'ACTIVE' && !user.email_verified_at) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'A user must verify their email before activation.' });
    }

    await user.update({ status: req.body.status }, { transaction });
    if (req.body.status === 'SUSPENDED') {
      await AuthSession.update(
        { revoked_at: new Date() },
        { where: { user_id: user.id, revoked_at: null }, transaction }
      );
    }
    await transaction.commit();
    return res.status(200).json({
      success: true,
      message: `User account ${req.body.status.toLowerCase()} successfully.`,
      data: { id: user.id, status: user.status }
    });
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    return next(error);
  }
};

module.exports = { dashboard, listUsers, getUser, updateUserStatus };
