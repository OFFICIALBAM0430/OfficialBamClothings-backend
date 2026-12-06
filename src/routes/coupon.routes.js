'use strict';

const express=require('express');
const Joi=require('joi');
const controller=require('../controllers/coupon.controller');
const {authenticate,authorize}=require('../middleware/auth.middleware');
const validate=require('../middleware/validate.middleware');
const schemas=require('../validators/coupon.validator');
const router=express.Router();
router.post('/validate',authenticate,validate(schemas.validateCouponSchema),controller.validate);
router.get('/admin',authenticate,authorize('ADMIN','SUPER_ADMIN'),controller.list);
router.post('/admin',authenticate,authorize('ADMIN','SUPER_ADMIN'),validate(schemas.createCouponSchema),controller.create);
router.patch('/admin/:couponId',authenticate,authorize('ADMIN','SUPER_ADMIN'),(req,res,next)=>{const {error,value}=Joi.number().integer().positive().validate(req.params.couponId,{convert:true});if(error)return res.status(400).json({success:false,message:'Invalid coupon ID.'});req.params.couponId=value;return next();},validate(schemas.updateCouponSchema),controller.update);
module.exports=router;
