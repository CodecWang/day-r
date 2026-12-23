import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://dayr.codec.wang',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Dayℝ',
      logo: { src: './public/orbit.svg' },
      favicon: '/orbit.svg',
      locales: {
        root: { label: '简体中文', lang: 'zh-CN' },
        en: { label: 'English' },
      },
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/CodecWang/day-r' }],
      components: { Hero: './src/Hero.astro' },
      customCss: ['./src/theme.css'],
      sidebar: [
        {
          label: '开始使用',
          translations: { en: 'Get started' },
          items: ['install', 'import', 'family'],
        },
        {
          label: '日常使用',
          translations: { en: 'Your photos' },
          items: ['browse', 'albums', 'search', 'places'],
        },
        {
          label: '管理与帮助',
          translations: { en: 'Manage & troubleshoot' },
          items: ['storage', 'help'],
        },
        {
          label: '部署与运维',
          translations: { en: 'Deployment and operations' },
          items: ['docker-config', 'docker-version', 'native', 'operations', 'backup'],
        },
      ],
    }),
  ],
});
