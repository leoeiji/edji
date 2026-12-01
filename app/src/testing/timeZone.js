/**
 * Jest global setup: tests run west of Greenwich, where the app is used. In
 * UTC (as in CI) a local day and a UTC day are the same, and date bugs pass.
 */
module.exports = async () => {
  process.env.TZ = 'America/Sao_Paulo';
};
