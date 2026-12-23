import colors from 'tailwindcss/colors';

// macOS 系统色板：强调色统一为系统蓝 #007AFF，危险 / 成功 / 警告分别取系统红、绿、橙，替代 Tailwind 默认色
const macBlue = {
  50: '#edf6ff', 100: '#d5eaff', 200: '#b0d8ff', 300: '#7dbeff', 400: '#3f9cff',
  500: '#007aff', 600: '#0066e0', 700: '#0052b8', 800: '#00418f', 900: '#00326e', 950: '#001c3f',
};
const macRed = {
  50: '#fff1f0', 100: '#ffe0dd', 200: '#ffc4c0', 300: '#ff9c95', 400: '#ff6b61',
  500: '#ff3b30', 600: '#e32a20', 700: '#bd1f17', 800: '#941a14', 900: '#781813', 950: '#410806',
};
const macGreen = {
  50: '#f0fbf3', 100: '#d9f5e1', 200: '#b2eac4', 300: '#80dba0', 400: '#4dc977',
  500: '#34c759', 600: '#28a54a', 700: '#22853e', 800: '#1d6a34', 900: '#1a572d', 950: '#0a2c16',
};
const macAmber = {
  50: '#fff8ec', 100: '#ffefd2', 200: '#ffdba3', 300: '#ffc26b', 400: '#ffa629',
  500: '#ff9500', 600: '#e07d00', 700: '#b96400', 800: '#934f04', 900: '#784108', 950: '#412106',
};

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './en/index.html', './src/**/*.{js,ts,jsx,tsx}', './node_modules/streamdown/dist/*.js'],
  theme: {
    extend: {
      colors: {
        background: 'hsl(var(--background) / <alpha-value>)',
        border: 'hsl(var(--border) / <alpha-value>)',
        // 半透明填充和浮层底色，深浅色由 index.css 中的变量切换
        fill: {
          DEFAULT: 'var(--fill)',
          subtle: 'var(--fill-subtle)',
          hover: 'var(--fill-hover)',
        },
        surface: 'var(--surface)',
        popover: 'var(--popover)',
        card: 'var(--card)',
        edge: 'var(--edge)',
        sunken: 'var(--sunken)',
        backdrop: 'var(--backdrop)',
        line: 'var(--line)',
        // 半透明顶栏与侧栏抽屉底色
        chrome: 'rgb(var(--chrome) / <alpha-value>)',
        // 输入框聚焦描边色
        'focus-line': 'var(--focus-line)',
        // 危险操作的悬停与浅底填充
        danger: {
          hover: 'var(--danger-hover)',
          soft: 'var(--danger-soft)',
          'soft-hover': 'var(--danger-soft-hover)',
        },
        // 灰阶文字：fg 用于标题和强调，其余依次减弱
        fg: {
          DEFAULT: 'rgb(var(--fg) / <alpha-value>)',
          body: 'rgb(var(--fg-body) / <alpha-value>)',
          secondary: 'rgb(var(--fg-secondary) / <alpha-value>)',
          muted: 'rgb(var(--fg-muted) / <alpha-value>)',
          faint: 'rgb(var(--fg-faint) / <alpha-value>)',
          disabled: 'rgb(var(--fg-disabled) / <alpha-value>)',
        },
        // 状态色浅底：浅色为 50 / 100 色阶，深色为 500 色阶的 10% / 20%
        tint: Object.fromEntries(['red', 'green', 'blue', 'yellow', 'amber', 'purple'].flatMap((hue) => [
          [hue, `var(--tint-${hue})`],
          [`${hue}-strong`, `var(--tint-${hue}-strong)`],
        ])),
        // 状态文字色：浅色为 600 / 700 色阶，深色为 400 / 300 色阶
        tone: Object.fromEntries(['red', 'green', 'blue', 'yellow', 'amber', 'purple'].flatMap((hue) => [
          [hue, `rgb(var(--tone-${hue}) / <alpha-value>)`],
          [`${hue}-strong`, `rgb(var(--tone-${hue}-strong) / <alpha-value>)`],
        ])),
        // 图片上的徽标、按钮和蒙层，深浅色模式相同
        scrim: {
          DEFAULT: 'rgb(0 0 0 / 0.5)',
          strong: 'rgb(0 0 0 / 0.65)',
        },
        // 系统色覆盖：blue / red / green / amber 使用 macOS 系统色阶
        blue: macBlue,
        red: macRed,
        green: macGreen,
        amber: macAmber,
        gray: colors.zinc,
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        muted: {
          DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
          foreground: 'hsl(var(--muted-foreground) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
          foreground: 'hsl(var(--primary-foreground) / <alpha-value>)',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar) / <alpha-value>)',
          foreground: 'hsl(var(--sidebar-foreground) / <alpha-value>)',
        },
      },
      boxShadow: {
        float: 'var(--shadow-float)',
      },
      fontFamily: {
        sans: ['var(--font-ui-sans)'],
        mono: ['var(--font-mono)'],
      },
    },
  },
  plugins: [],
}
