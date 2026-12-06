'use strict';

const service = require('../services/wishlist.service');
const list = async (req, res, next) => {
  try { return res.status(200).json({ success: true, data: await service.listWishlist(req.user.id) }); }
  catch (error) { return next(error); }
};
const add = async (req, res, next) => {
  try {
    const item = await service.addWishlistItem(req.user.id, req.validatedParams.productId);
    return res.status(201).json({ success: true, message: 'Product saved to your wishlist.', data: item });
  } catch (error) { return next(error); }
};
const remove = async (req, res, next) => {
  try {
    const result = await service.removeWishlistItem(req.user.id, req.validatedParams.productId);
    return res.status(200).json({ success: true, message: 'Product removed from your wishlist.', data: result });
  } catch (error) { return next(error); }
};
module.exports = { list, add, remove };
