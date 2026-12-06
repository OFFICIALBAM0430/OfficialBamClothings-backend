'use strict';

module.exports = {
  async up(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      const [existingZones] = await queryInterface.sequelize.query(
        "SELECT id, country_codes FROM shipping_zones WHERE name = 'Nigeria' LIMIT 1",
        { transaction }
      );

      let zoneId;
      if (existingZones.length) {
        zoneId = existingZones[0].id;
        const codes = Array.isArray(existingZones[0].country_codes)
          ? existingZones[0].country_codes
          : [];
        if (!codes.includes('NG')) {
          const [activeZones] = await queryInterface.sequelize.query(
            "SELECT id, name, country_codes FROM shipping_zones WHERE is_active = TRUE",
            { transaction }
          );
          const conflict = activeZones.find((zone) =>
            String(zone.id) !== String(zoneId) &&
            Array.isArray(zone.country_codes) &&
            zone.country_codes.includes('NG')
          );
          if (conflict) {
            throw new Error(`Nigeria (NG) is already assigned to active shipping zone "${conflict.name}". Resolve that zone before applying this migration.`);
          }
          await queryInterface.sequelize.query(
            "UPDATE shipping_zones SET country_codes = :codes, is_active = TRUE, updated_at = NOW() WHERE id = :id",
            { replacements: { codes: JSON.stringify([...codes, 'NG']), id: zoneId }, transaction }
          );
        } else {
          await queryInterface.sequelize.query(
            "UPDATE shipping_zones SET is_active = TRUE, updated_at = NOW() WHERE id = :id",
            { replacements: { id: zoneId }, transaction }
          );
        }
      } else {
        const [activeZones] = await queryInterface.sequelize.query(
          "SELECT id, name, country_codes FROM shipping_zones WHERE is_active = TRUE",
          { transaction }
        );
        const conflict = activeZones.find((zone) =>
          Array.isArray(zone.country_codes) && zone.country_codes.includes('NG')
        );
        if (conflict) {
          throw new Error(`Nigeria (NG) is already assigned to active shipping zone "${conflict.name}". Resolve that zone before applying this migration.`);
        }
        const [created] = await queryInterface.sequelize.query(
          "INSERT INTO shipping_zones (name, country_codes, is_active, created_at, updated_at) VALUES ('Nigeria', '[\"NG\"]'::jsonb, TRUE, NOW(), NOW()) RETURNING id",
          { transaction }
        );
        zoneId = created[0].id;
      }

      const [rates] = await queryInterface.sequelize.query(
        "SELECT id FROM shipping_rates WHERE zone_id = :zoneId AND service_code = 'NG_STANDARD' AND currency_code = 'NGN' LIMIT 1",
        { replacements: { zoneId }, transaction }
      );
      if (!rates.length) {
        await queryInterface.sequelize.query(
          "INSERT INTO shipping_rates (zone_id, name, service_code, currency_code, flat_rate_minor, free_shipping_threshold_minor, min_delivery_days, max_delivery_days, is_active, created_at, updated_at) VALUES (:zoneId, 'Nigeria Standard Delivery', 'NG_STANDARD', 'NGN', 350000, NULL, 2, 5, TRUE, NOW(), NOW())",
          { replacements: { zoneId }, transaction }
        );
      } else {
        await queryInterface.sequelize.query(
          "UPDATE shipping_rates SET name = 'Nigeria Standard Delivery', flat_rate_minor = 350000, free_shipping_threshold_minor = NULL, min_delivery_days = 2, max_delivery_days = 5, is_active = TRUE, updated_at = NOW() WHERE id = :id",
          { replacements: { id: rates[0].id }, transaction }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  async down(queryInterface) {
    const transaction = await queryInterface.sequelize.transaction();
    try {
      await queryInterface.sequelize.query(
        "DELETE FROM shipping_rates WHERE service_code = 'NG_STANDARD' AND currency_code = 'NGN'",
        { transaction }
      );
      await queryInterface.sequelize.query(
        "DELETE FROM shipping_zones WHERE name = 'Nigeria' AND country_codes @> '[\"NG\"]'::jsonb AND NOT EXISTS (SELECT 1 FROM shipping_rates WHERE shipping_rates.zone_id = shipping_zones.id)",
        { transaction }
      );
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};
