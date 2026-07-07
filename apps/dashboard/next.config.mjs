/** @type {import('next').NextConfig} */
export default {
  serverExternalPackages: ['pg'],
  experimental: {
    extensionAlias: {
      '.js': ['.ts', '.tsx', '.js'],
    },
  },
};
