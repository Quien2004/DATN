import path from 'node:path';
import type { NextConfig } from 'next';
const config: NextConfig = {
  devIndicators: false,
  turbopack: {root: path.resolve(__dirname,'../..')},
  async headers(){
    return [{source:'/admin/:path*',headers:[
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Content-Security-Policy',value:"frame-ancestors 'none'; form-action 'self'"},
      {key:'Referrer-Policy',value:'no-referrer'},
      {key:'X-Robots-Tag',value:'noindex, nofollow'},
    ]}];
  },
  async rewrites() {
    const api = process.env.STATION_API || 'http://127.0.0.1:8100';
    return [{source:'/api/v1/admin/:path*', destination:(process.env.ADMIN_API || api) + '/api/v1/admin/:path*'}, {source:'/api/v1/:path*', destination:api + '/api/v1/:path*'}];
  }
};
export default config;
