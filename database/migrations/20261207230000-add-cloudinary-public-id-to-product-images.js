'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('product_images', 'cloudinary_public_id', {
      type: Sequelize.STRING(255),
      allowNull: true
    });
    await queryInterface.addIndex('product_images', ['cloudinary_public_id'], {
      name: 'product_images_cloudinary_public_id_unique',
      unique: true,
      where: { cloudinary_public_id: { [Sequelize.Op.ne]: null } }
    });
  },

  async down(queryInterface) {
    await queryInterface.removeIndex('product_images', 'product_images_cloudinary_public_id_unique');
    await queryInterface.removeColumn('product_images', 'cloudinary_public_id');
  }
};
