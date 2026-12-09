/**
 * Tailwind 与 Antd 5 共存方案（V1.0 技术文档 2.2）。
 * preflight:false 必须保留：关闭 CSS reset，避免污染 antd 组件默认样式。
 * 仅保留 utilities，品牌色与 Antd ConfigProvider token 对齐。
 */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#1E3D2B', soft: '#E7EDE2', amber: '#C08A2D' },
      },
    },
  },
  plugins: [],
};
