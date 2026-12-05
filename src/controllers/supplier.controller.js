const { Supplier, SupplierProduct, InventoryLocation, ProductVariant } = require('../models');

const listSuppliers = async (req, res, next) => {
  try {
    const suppliers = await Supplier.findAll({
      include: [{ model: InventoryLocation, as: 'locations' }, { model: SupplierProduct, as: 'supplierProducts' }],
      order: [['created_at', 'DESC']]
    });
    return res.status(200).json({ success: true, data: suppliers });
  } catch (error) { return next(error); }
};

const createSupplier = async (req, res, next) => {
  try {
    const supplier = await Supplier.create(req.body);
    return res.status(201).json({ success: true, message: 'Supplier created.', data: supplier });
  } catch (error) { return next(error); }
};

const updateSupplierStatus = async (req, res, next) => {
  try {
    const supplier = await Supplier.findByPk(req.params.supplierId);
    if (!supplier) return res.status(404).json({ success: false, message: 'Supplier not found.' });
    await supplier.update({ status: req.body.status });
    return res.status(200).json({ success: true, message: 'Supplier status updated.', data: supplier });
  } catch (error) { return next(error); }
};

const addSupplierProduct = async (req, res, next) => {
  try {
    const supplier = await Supplier.findByPk(req.params.supplierId);
    if (!supplier) return res.status(404).json({ success: false, message: 'Supplier not found.' });
    const variant = await ProductVariant.findByPk(req.body.variant_id);
    if (!variant) return res.status(404).json({ success: false, message: 'Product variant not found.' });
    const supplierProduct = await SupplierProduct.create({
      ...req.body,
      supplier_id: supplier.id
    });
    return res.status(201).json({ success: true, message: 'Supplier product linked.', data: supplierProduct });
  } catch (error) { return next(error); }
};

const createLocation = async (req, res, next) => {
  try {
    if (req.body.supplier_id) {
      const supplier = await Supplier.findByPk(req.body.supplier_id);
      if (!supplier) return res.status(404).json({ success: false, message: 'Supplier not found.' });
      if (req.body.location_type !== 'SUPPLIER_WAREHOUSE') {
        return res.status(400).json({ success: false, message: 'Supplier locations must use SUPPLIER_WAREHOUSE type.' });
      }
    } else if (req.body.location_type !== 'OWN_WAREHOUSE') {
      return res.status(400).json({ success: false, message: 'A non-supplier location must use OWN_WAREHOUSE type.' });
    }
    const location = await InventoryLocation.create(req.body);
    return res.status(201).json({ success: true, message: 'Inventory location created.', data: location });
  } catch (error) { return next(error); }
};

module.exports = { listSuppliers, createSupplier, updateSupplierStatus, addSupplierProduct, createLocation };
