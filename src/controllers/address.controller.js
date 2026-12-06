'use strict';

const service = require('../services/address.service');

const list = async (req, res, next) => {
  try {
    return res.status(200).json({ success: true, data: await service.listAddresses(req.user.id) });
  } catch (error) { return next(error); }
};
const create = async (req, res, next) => {
  try {
    return res.status(201).json({
      success: true,
      message: 'Address saved.',
      data: await service.createAddress(req.user.id, req.body)
    });
  } catch (error) { return next(error); }
};
const update = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      message: 'Address updated.',
      data: await service.updateAddress(req.user.id, req.validatedParams.addressId, req.body)
    });
  } catch (error) { return next(error); }
};
const remove = async (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      message: 'Address deleted.',
      data: await service.deleteAddress(req.user.id, req.validatedParams.addressId)
    });
  } catch (error) { return next(error); }
};

module.exports = { list, create, update, remove };
