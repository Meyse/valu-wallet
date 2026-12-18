// A test that formats a date must give the same result on every machine: a laptop in CET, GitHub in
// UTC. Jest starts its workers after this file, so they get the same time zone.
module.exports = async () => {
  process.env.TZ = 'UTC';
};
