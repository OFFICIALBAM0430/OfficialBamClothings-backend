'use strict';

const parseTrustProxy = (value) => {
  if (value === undefined || value === null || String(value).trim() === '') return false;
  const normalized = String(value).trim();
  const hops = Number(normalized);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  return normalized.split(',').map((entry) => entry.trim()).filter(Boolean);
};

module.exports = { parseTrustProxy };
