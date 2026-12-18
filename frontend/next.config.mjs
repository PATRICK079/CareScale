export default {
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination:
          (process.env.API_ORIGIN || "http://127.0.0.1:8100") +
          "/api/v1/:path*",
      },
    ];
  },
};
