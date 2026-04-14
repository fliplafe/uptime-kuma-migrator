require("dotenv").config();

function required(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`error: missing required env var ${name}`);
    console.error(`copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
  return v;
}

function loadEndpoint(prefix) {
  return {
    url: required(`${prefix}_URL`),
    username: required(`${prefix}_USERNAME`),
    password: required(`${prefix}_PASSWORD`),
    token: process.env[`${prefix}_TOKEN`] || "",
  };
}

module.exports = { loadEndpoint };
