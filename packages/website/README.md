# ApiKeel Marketing Website

## ESA Pages 部署

官网通过 Next.js 静态导出生成 `out/`，包含中英文页面、GIF、JS/CSS、robots.txt 和 sitemap.xml。Pages 项目根目录为 `packages/website`，配置见 `esa.jsonc`。在线应用和数据库不属于此项目。

```powershell
npm ci
npm run build
npm run type-check
npm run lint
npm run esa:dev
```

本地预览需要 Node.js 22.12 或以上，使用构建产物模拟 ESA Pages 的静态文件和无扩展名 HTML 路由，避免 Windows 上 ESA CLI 开发运行时的静态资源限制。`deploy/esa.ts` 仅处理未带语言前缀的页面跳转和缺失资源；已有静态资源由 Pages 直接返回。语言选择优先使用 `NEXT_LOCALE` Cookie，其次使用浏览器的 `Accept-Language`，默认中文。

Pages 项目为 `apikeel-website`，可按需绑定自有域名（例如 `apikeel.example.com` 与 `www.apikeel.example.com`）。在线应用与数据库不属于此项目。

完成 ESA CLI 登录并确认账号与站点所属账号一致后，可运行 `npm run esa:deploy` 构建并发布。新部署先通过临时预览地址验证中英文页面和资源，再发布到生产环境。

Git 导入时设置安装命令 `npm ci`、构建命令 `npm run build`、静态资源目录 `out`。Docker 备用部署继续监听端口 3000，由 Nginx 提供静态站点。

```powershell
npm run type-check
npm run lint
npx --no-install esa-cli deploy ./deploy/esa.ts --assets ./out --name apikeel-website --environment production --no-preview
```

A modern, professional marketing website for ApiKeel - an API documentation and testing tool that serves as a powerful alternative to Postman and Apifox.

## 🚀 Features

- **Modern Design**: Clean, developer-focused aesthetic with professional appearance
- **Responsive**: Mobile-first design that works perfectly on all devices
- **Performance Optimized**: Fast loading times with Next.js optimization
- **SEO Ready**: Comprehensive SEO optimization with meta tags and structured data
- **Accessibility**: Built with accessibility best practices in mind

## 🛠️ Tech Stack

- **Framework**: Next.js 15.5.2 with App Router
- **Styling**: Tailwind CSS 4.0
- **Language**: TypeScript
- **Icons**: Lucide React
- **Fonts**: Geist Sans & Geist Mono

## 📱 Sections

- **Hero Section**: Compelling value proposition and main CTA
- **Features Comparison**: Detailed comparison with Postman and Apifox
- **Product Showcase**: Interactive demo and feature highlights
- **Pricing**: Transparent pricing plans with feature breakdown
- **About**: Company story, values, and team information
- **Contact**: Multiple contact methods and FAQ section

## 🚀 Getting Started

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Run the development server**:
   ```bash
   npm run dev
   ```

3. **Open your browser**:
   Navigate to [http://localhost:3000](http://localhost:3000) to see the website.

## 📁 Project Structure

```
src/
├── app/                    # Next.js App Router
│   ├── globals.css        # Global styles
│   ├── [locale]/          # Chinese and English routes
│   │   ├── layout.tsx     # Root layout with SEO
│   │   ├── page.tsx       # Home page
│   │   └── loading.tsx    # Loading component
│   ├── sitemap.ts         # SEO sitemap
│   └── robots.ts          # SEO robots.txt
├── components/
│   ├── layout/            # Layout components
│   │   ├── Header.tsx     # Navigation header
│   │   └── Footer.tsx     # Site footer
│   ├── sections/          # Page sections
│   │   ├── HeroSection.tsx
│   │   ├── ComparisonSection.tsx
│   │   ├── ProductShowcase.tsx
│   │   ├── PricingSection.tsx
│   │   ├── AboutSection.tsx
│   │   └── ContactSection.tsx
│   └── seo/               # SEO components
│       └── StructuredData.tsx
```

## 🎨 Customization

### Colors
The website uses a blue and purple color scheme. Main colors:
- Primary Blue: `#2563eb` (blue-600)
- Secondary Purple: `#7c3aed` (purple-600)
- Gray scale for text and backgrounds

### Content
All content is easily customizable by editing the respective component files. Key areas to update:
- Company information in `AboutSection.tsx`
- Pricing plans in `PricingSection.tsx`
- Feature comparisons in `ComparisonSection.tsx`
- Contact details in `ContactSection.tsx`

### SEO
Update SEO information in:
- `src/app/[locale]/layout.tsx` - Meta tags and Open Graph
- `src/components/seo/StructuredData.tsx` - Structured data
- `src/app/sitemap.ts` - Sitemap configuration

## 📱 Mobile Responsiveness

The website is built with mobile-first design principles:
- Responsive navigation with mobile menu
- Optimized touch targets for mobile devices
- Flexible grid layouts that adapt to screen size
- Readable typography across all devices

## 🔧 Build & Deploy

1. **Build for production**:
   ```bash
   npm run build
   ```

2. **Preview the static production build locally**:
   ```bash
   npm start
   ```

3. **Deploy**: Publish to ESA Pages using the instructions above, or serve `out/` on another static hosting service.

## 📊 Performance

- Optimized images and fonts
- Minimal JavaScript bundle
- Efficient CSS with Tailwind
- Fast page loads with Next.js optimization
- SEO-friendly structure

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test responsiveness across devices
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License.
