const { Inventory, InventoryLocation, ProductVariant, Supplier } = require('../models');
const inventoryService = require('../services/inventory.service');

const listInventory = async (req, res, next) => {
  try {
    const records = await Inventory.findAll({
      include: [
        { model: ProductVariant, as: 'variant' },
        { model: InventoryLocation, as: 'location' },
        { model: Supplier, as: 'supplier' }
      ],
      order: [['updated_at', 'DESC']]
    });
    return res.status(200).json({ success: true, data: records });
  } catch (error) { return next(error); }
};


const listLocations = async (req, res, next) => {
  try {
    const locations = await InventoryLocation.findAll({
      where: { is_active: true },
      include: [{ model: Supplier, as: 'supplier', attributes: ['id', 'name'], required: false }],
      order: [['name', 'ASC']]
    });
    return res.status(200).json({ success: true, data: locations });
  } catch (error) { return next(error); }
};

const receiveStock = async (req, res, next) => {
  try {
    const result = await inventoryService.receiveStock({
      variantId: req.body.variant_id,
      locationId: req.body.location_id,
      supplierId: req.body.supplier_id ?? null,
      quantity: req.body.quantity,
      notes: req.body.notes || null,
      referenceId: req.body.reference_id || null,
      createdBy: req.user.id
    });
    return res.status(201).json({ success: true, message: 'Stock received.', data: result });
  } catch (error) { return next(error); }
};

const adjustStock = async (req, res, next) => {
  try {
    const result = await inventoryService.adjustStock({
      inventoryId: req.params.inventoryId,
      quantityChange: req.body.quantity_change,
      notes: req.body.notes,
      referenceId: req.body.reference_id || null,
      createdBy: req.user.id
    });
    return res.status(200).json({ success: true, message: 'Stock adjusted.', data: result });
  } catch (error) { return next(error); }
};

const reserveStock = async (req, res, next) => {
  try {
    const result = await inventoryService.reserveStock({
      inventoryId: req.body.inventory_id,
      quantity: req.body.quantity,
      referenceType: req.body.reference_type,
      referenceId: req.body.reference_id,
      expiresAt: req.body.expires_at || null
    });
    return res.status(201).json({ success: true, message: 'Stock reserved.', data: result });
  } catch (error) { return next(error); }
};

const releaseReservation = async (req, res, next) => {
  try {
    const result = await inventoryService.releaseReservation(req.params.reservationId);
    return res.status(200).json({ success: true, message: 'Reservation released.', data: result });
  } catch (error) { return next(error); }
};

const fulfillReservation = async (req, res, next) => {
  try {
    const result = await inventoryService.fulfillReservation({
      reservationId: req.params.reservationId,
      createdBy: req.user.id,
      notes: req.body.notes || null
    });
    return res.status(200).json({ success: true, message: 'Reservation fulfilled.', data: result });
  } catch (error) { return next(error); }
};

module.exports = { listInventory, listLocations, receiveStock, adjustStock, reserveStock, releaseReservation, fulfillReservation };
