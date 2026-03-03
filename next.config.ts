import type { NextConfig } from "next";
import webpack from "webpack";
import path from "path";

const nextConfig: NextConfig = {
  // Ensure pdfjs-dist is included in serverless function bundles
  outputFileTracingIncludes: {
    '/api/**/*': ['./node_modules/pdfjs-dist/**/*'],
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      // Replace worker file imports with mock to prevent module resolution errors
      config.plugins = config.plugins || [];
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(
          /pdf\.worker\.(min\.)?(mjs|js)$/,
          path.resolve(__dirname, 'pdf-worker-mock.js')
        )
      );
      
      // Ensure pdfjs-dist is properly resolved and bundled
      config.resolve = config.resolve || {};
      config.resolve.alias = {
        ...config.resolve.alias,
        // Ensure pdfjs-dist resolves correctly
        'pdfjs-dist': path.resolve(__dirname, 'node_modules/pdfjs-dist'),
      };
      
      // Don't externalize pdfjs-dist - bundle it instead
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals = config.externals.filter(
          (ext: any) => ext !== 'pdfjs-dist' && (typeof ext !== 'string' || ext !== 'pdfjs-dist')
        );
      } else if (typeof config.externals === 'function') {
        const originalExternals = config.externals;
        config.externals = (context: string, request: string, callback: Function) => {
          if (request === 'pdfjs-dist' || request.startsWith('pdfjs-dist/')) {
            return callback();
          }
          return originalExternals(context, request, callback);
        };
      }
    }
    return config;
  },
  eslint: {
    // Allow production builds to proceed even with linting errors
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Allow production builds to proceed even with type errors
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
