'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
  
    await queryInterface.createTable('suppliers', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      name: {
        type: Sequelize.STRING(180),
        allowNull: false
      },
      contact_person: {
        type: Sequelize.STRING(150),
        allowNull: true
      },
      email: {
        type: Sequelize.STRING(255),
        allowNull: true
      },
      phone: {
        type: Sequelize.STRING(30),
        allowNull: true
      },
      country_code: {
        type: Sequelize.STRING(2),
        allowNull: true
      },
      country: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      address: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      status: {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'PENDING'
      },
      notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex('suppliers', ['status']);
    await queryInterface.addIndex('suppliers', ['email']);
    
    await queryInterface.createTable('supplier_products', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      supplier_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'suppliers',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      variant_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'product_variants',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      supplier_sku: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      supplier_cost_minor: {
        type: Sequelize.BIGINT,
        allowNull: true
      },
      currency_code: {
        type: Sequelize.STRING(3),
        allowNull: true
      },
      estimated_lead_time_days: {
        type: Sequelize.INTEGER,
        allowNull: true
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      last_stock_check_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex(
      'supplier_products',
      ['supplier_id', 'variant_id'],
      { unique: true }
    );
    await queryInterface.addIndex(
      'supplier_products',
      ['variant_id', 'is_active']
    );
    
    await queryInterface.createTable('inventory_locations', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      supplier_id: {
        type: Sequelize.BIGINT,
        allowNull: true,
        references: {
          model: 'suppliers',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      name: {
        type: Sequelize.STRING(150),
        allowNull: false
      },
      location_type: {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'OWN_WAREHOUSE'
      },
      country_code: {
        type: Sequelize.STRING(2),
        allowNull: true
      },
      country: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      state: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      city: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      address: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      is_active: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex(
      'inventory_locations',
      ['supplier_id']
    );
    await queryInterface.addIndex(
      'inventory_locations',
      ['location_type', 'is_active']
    );
    
    await queryInterface.createTable('inventory', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      variant_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'product_variants',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      location_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'inventory_locations',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      supplier_id: {
        type: Sequelize.BIGINT,
        allowNull: true,
        references: {
          model: 'suppliers',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      quantity_on_hand: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      quantity_reserved: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      reorder_level: {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      last_counted_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex(
      'inventory',
      ['variant_id', 'location_id', 'supplier_id'],
      {
        unique: true,
        where: { supplier_id: null },
        name: 'inventory_own_stock_unique'
      }
    );
    await queryInterface.addIndex(
      'inventory',
      ['variant_id', 'location_id', 'supplier_id'],
      {
        unique: true,
        where: { supplier_id: { [Sequelize.Op.ne]: null } },
        name: 'inventory_supplier_stock_unique'
      }
    );
    await queryInterface.addConstraint('inventory', {
      fields: ['quantity_on_hand'],
      type: 'check',
      where: {
        quantity_on_hand: { [Sequelize.Op.gte]: 0 }
      },
      name: 'inventory_quantity_on_hand_nonnegative'
    });
    await queryInterface.addConstraint('inventory', {
      fields: ['quantity_reserved'],
      type: 'check',
      where: {
        quantity_reserved: { [Sequelize.Op.gte]: 0 }
      },
      name: 'inventory_quantity_reserved_nonnegative'
    });
    await queryInterface.addConstraint('inventory', {
      fields: ['reorder_level'],
      type: 'check',
      where: {
        reorder_level: { [Sequelize.Op.gte]: 0 }
      },
      name: 'inventory_reorder_level_nonnegative'
    });
    
    await queryInterface.createTable('inventory_movements', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      inventory_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'inventory',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      movement_type: {
        type: Sequelize.STRING(40),
        allowNull: false
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      quantity_before: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      quantity_after: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      reference_type: {
        type: Sequelize.STRING(50),
        allowNull: true
      },
      reference_id: {
        type: Sequelize.STRING(100),
        allowNull: true
      },
      notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      created_by: {
        type: Sequelize.BIGINT,
        allowNull: true,
        references: {
          model: 'users',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex(
      'inventory_movements',
      ['inventory_id', 'created_at']
    );
    await queryInterface.addIndex(
      'inventory_movements',
      ['reference_type', 'reference_id']
    );
    
    await queryInterface.createTable('stock_reservations', {
      id: {
        type: Sequelize.BIGINT,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      inventory_id: {
        type: Sequelize.BIGINT,
        allowNull: false,
        references: {
          model: 'inventory',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      },
      quantity: {
        type: Sequelize.INTEGER,
        allowNull: false
      },
      reference_type: {
        type: Sequelize.STRING(50),
        allowNull: false
      },
      reference_id: {
        type: Sequelize.STRING(100),
        allowNull: false
      },
      status: {
        type: Sequelize.STRING(30),
        allowNull: false,
        defaultValue: 'ACTIVE'
      },
      expires_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      released_at: {
        type: Sequelize.DATE,
        allowNull: true
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
      }
    });
    await queryInterface.addIndex(
      'stock_reservations',
      ['inventory_id', 'status']
    );
    await queryInterface.addIndex(
      'stock_reservations',
      ['reference_type', 'reference_id']
    );
    await queryInterface.addIndex(
      'stock_reservations',
      ['expires_at', 'status']
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable('stock_reservations');
    await queryInterface.dropTable('inventory_movements');
    await queryInterface.dropTable('inventory');
    await queryInterface.dropTable('inventory_locations');
    await queryInterface.dropTable('supplier_products');
    await queryInterface.dropTable('suppliers');
  }
};