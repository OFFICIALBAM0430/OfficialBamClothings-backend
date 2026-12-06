'use strict';

const service = require('../services/coupon.service');
const validate = async (req,res,next) => {
  try { return res.status(200).json({success:true,message:'Coupon is valid for your current cart.',data:await service.validateForCart(req.user.id,req.body.code)}); }
  catch(error){return next(error);}
};
const list = async (req,res,next) => {
  try{return res.status(200).json({success:true,data:await service.listCoupons()});}
  catch(error){return next(error);}
};
const create = async (req,res,next) => {
  try{return res.status(201).json({success:true,message:'Coupon created.',data:await service.createCoupon(req.body)});}
  catch(error){return next(error);}
};
const update = async (req,res,next) => {
  try{return res.status(200).json({success:true,message:'Coupon updated.',data:await service.updateCoupon(req.params.couponId,req.body)});}
  catch(error){return next(error);}
};
module.exports = { validate, list, create, update };
