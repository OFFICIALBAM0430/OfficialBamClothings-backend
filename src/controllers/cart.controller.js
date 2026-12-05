const service = require('../services/cart.service');

const getCart = async (req, res, next) => {
  try { return res.status(200).json({ success: true, data: await service.getCart(req.user.id) }); }
  catch (error) { return next(error); }
};
const addItem = async (req, res, next) => {
  try { return res.status(200).json({ success: true, message: 'Item added to cart.', data: await service.addItem(req.user.id, req.body) }); }
  catch (error) { return next(error); }
};
const updateItem = async (req, res, next) => {
  try { return res.status(200).json({ success: true, message: 'Cart item updated.', data: await service.updateItem(req.user.id, req.validatedParams.itemId, req.body.quantity) }); }
  catch (error) { return next(error); }
};
const removeItem = async (req, res, next) => {
  try { return res.status(200).json({ success: true, message: 'Cart item removed.', data: await service.removeItem(req.user.id, req.validatedParams.itemId) }); }
  catch (error) { return next(error); }
};
const clearCart = async (req, res, next) => {
  try { await service.clearCart(req.user.id); return res.status(200).json({ success: true, message: 'Cart cleared.' }); }
  catch (error) { return next(error); }
};
const previewCheckout = async (req, res, next) => {
  try { return res.status(200).json({ success: true, data: await service.previewCheckout(req.user.id, req.body) }); }
  catch (error) { return next(error); }
};
module.exports = { getCart, addItem, updateItem, removeItem, clearCart, previewCheckout };
