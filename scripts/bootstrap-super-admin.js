'use strict';

require('dotenv').config();

const readline = require('node:readline');
const bcrypt = require('bcryptjs');
const { sequelize } = require('../src/config/database');
const { User, Role } = require('../src/models');

const ask = (question) => new Promise((resolve, reject) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question(question, (answer) => {
    rl.close();
    resolve(answer.trim());
  });
  rl.on('SIGINT', () => {
    rl.close();
    reject(new Error('Bootstrap cancelled.'));
  });
});

const askHidden = (question) => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    reject(new Error('Run this command in an interactive terminal so the password can be entered without echo.'));
    return;
  }
  process.stdout.write(question);
  let value = '';
  const cleanup = () => {
    process.stdin.removeListener('data', onData);
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdout.write('\n');
  };
  const onData = (chunk) => {
    for (const char of chunk.toString('utf8')) {
      if (char === '\u0003') {
        cleanup();
        reject(new Error('Bootstrap cancelled.'));
        return;
      }
      if (char === '\r' || char === '\n') {
        cleanup();
        resolve(value);
        return;
      }
      if (char === '\u007f' || char === '\b') {
        value = value.slice(0, -1);
      } else if (char >= ' ' && char <= '~') {
        value += char;
      }
    }
  };
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', onData);
});

const validPassword = (password) => password.length >= 14
  && /[a-z]/.test(password)
  && /[A-Z]/.test(password)
  && /\d/.test(password)
  && /[^A-Za-z0-9]/.test(password);

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured. Use your local .env file; do not run this from a public endpoint.');
  }

  const email = (await ask('Initial SUPER_ADMIN email: ')).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Enter a valid email address.');
  }

  const password = await askHidden('Create a strong password (input hidden): ');
  if (!validPassword(password)) {
    throw new Error('Password must be at least 14 characters and include lowercase, uppercase, a number and a symbol.');
  }
  const confirmation = await askHidden('Confirm password: ');
  if (password !== confirmation) throw new Error('Passwords do not match.');

  await sequelize.authenticate();

  await sequelize.transaction({ isolationLevel: 'SERIALIZABLE' }, async (transaction) => {
    // Serialize concurrent bootstrap attempts across processes.
    await sequelize.query('SELECT pg_advisory_xact_lock(734928104, 1)', { transaction });

    const existingSuperAdmin = await User.findOne({
      include: [{ model: Role, as: 'role', where: { name: 'SUPER_ADMIN' }, required: true }],
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    if (existingSuperAdmin) {
      throw new Error('A SUPER_ADMIN already exists. Bootstrap is permanently closed.');
    }

    const existingUser = await User.findOne({ where: { email }, transaction, lock: transaction.LOCK.UPDATE });
    if (existingUser) {
      throw new Error('That email already belongs to an account. Bootstrap will not promote or modify existing users.');
    }

    const [role] = await Role.findOrCreate({
      where: { name: 'SUPER_ADMIN' },
      defaults: { description: 'Initial platform owner with full administrative access' },
      transaction
    });

    const password_hash = await bcrypt.hash(password, 12);
    await User.create({
      role_id: role.id,
      first_name: 'Platform',
      last_name: 'Administrator',
      email,
      password_hash,
      status: 'ACTIVE',
      email_verified_at: new Date()
    }, { transaction });
  });

  process.stdout.write('\nInitial SUPER_ADMIN created. Sign in through the normal authentication API, then enrol authenticator MFA immediately.\n');
}

main()
  .catch((error) => {
    process.stderr.write(`Bootstrap failed: ${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => {});
  });
