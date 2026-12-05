const service = require('../services/shipping.service');
const { ShippingZone, ShippingRate } = require('../models');

const createZone = async (req, res, next) => {
  try { return res.status(201).json({ success: true, message: 'Shipping zone created.', data: await service.createZone(req.body) }); }
  catch (error) { return next(error); }
};
const listZones = async (req, res, next) => {
  try { return res.status(200).json({ success: true, data: await service.listZones() }); }
  catch (error) { return next(error); }
};
const updateZone = async (req, res, next) => {
  try {
    const zone = await ShippingZone.findByPk(req.validatedParams.zoneId);
    if (!zone) return res.status(404).json({ success: false, message: 'Shipping zone not found.' });
    if (req.body.is_active === false) await zone.update({ is_active: false });
    else if (req.body.is_active === true) {
      const others = await ShippingZone.findAll({ where: { is_active: true } });
      const overlap = others.find((item) => String(item.id) !== String(zone.id) && item.country_codes.some((code) => zone.country_codes.includes(code)));
      if (overlap) return res.status(409).json({ success: false, message: 'Countries overlap with another active shipping zone.' });
      await zone.update({ is_active: true });
    }
    if (req.body.name) await zone.update({ name: req.body.name });
    return res.status(200).json({ success: true, message: 'Shipping zone updated.', data: zone });
  } catch (error) { return next(error); }
};
const createRate = async (req, res, next) => {
  try { return res.status(201).json({ success: true, message: 'Shipping rate created.', data: await service.createRate(req.validatedParams.zoneId, req.body) }); }
  catch (error) { return next(error); }
};
const updateRate = async (req, res, next) => {
  try {
    const rate = await ShippingRate.findByPk(req.validatedParams.rateId);
    if (!rate) return res.status(404).json({ success: false, message: 'Shipping rate not found.' });
    const nextMin = req.body.min_delivery_days ?? rate.min_delivery_days;
    const nextMax = req.body.max_delivery_days ?? rate.max_delivery_days;
    if (nextMax < nextMin) return res.status(400).json({ success: false, message: 'Maximum delivery days cannot be less than minimum delivery days.' });
    await rate.update(req.body);
    return res.status(200).json({ success: true, message: 'Shipping rate updated.', data: rate });
  } catch (error) { return next(error); }
};
const quoteCart = async (req, res, next) => {
  try { return res.status(200).json({ success: true, data: await service.quoteCart(req.user.id, req.body) }); }
  catch (error) { return next(error); }
};
module.exports = { createZone, listZones, updateZone, createRate, updateRate, quoteCart };