'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('product_variants', 'price_minor', {
      type: Sequelize.BIGINT,
      allowNull: false,
      defaultValue: 0
    });
    await queryInterface.addColumn('product_variants', 'compare_at_price_minor', {
      type: Sequelize.BIGINT,
      allowNull: true
    });
    await queryInterface.addColumn('product_variants', 'currency_code', {
      type: Sequelize.STRING(3),
      allowNull: false,
      defaultValue: 'NGN'
    });
    await queryInterface.addConstraint('product_variants', {
      fields: ['price_minor'],
      type: 'check',
      where: { price_minor: { [Sequelize.Op.gte]: 0 } },
      name: 'product_variants_price_minor_nonnegative'
    });
    await queryInterface.addConstraint('product_variants', {
      fields: ['compare_at_price_minor'],
      type: 'check',
      where: {
        [Sequelize.Op.or]: [
          { compare_at_price_minor: null },
          { compare_at_price_minor: { [Sequelize.Op.gte]: 0 } }
        ]
      },
      name: 'product_variants_compare_price_nonnegative'
    });
  },

  async down(queryInterface) {
    await queryInterface.removeConstraint('product_variants', 'product_variants_compare_price_nonnegative');
    await queryInterface.removeConstraint('product_variants', 'product_variants_price_minor_nonnegative');
    await queryInterface.removeColumn('product_variants', 'currency_code');
    await queryInterface.removeColumn('product_variants', 'compare_at_price_minor');
    await queryInterface.removeColumn('product_variants', 'price_minor');
  }
};
