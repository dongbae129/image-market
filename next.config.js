const { PHASE_PRODUCTION_BUILD } = require('next/constants');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  images: {
    loader: 'custom',
    loaderFile: './src/app/product/[id]/_lib/llTest.js'
  }
};

module.exports = (phase) => {
  const config = {
    ...nextConfig,
    ...(phase === PHASE_PRODUCTION_BUILD && {
      typescript: { tsconfigPath: 'tsconfig.build.json' }
    })
  };

  return process.env.ANALYZE === 'true'
    ? require('@next/bundle-analyzer')({ enabled: true })(config)
    : config;
};
