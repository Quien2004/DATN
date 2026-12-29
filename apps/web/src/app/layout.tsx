import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import './globals.css';
import './tools.css';
import './overview.css';

export const metadata = {title: 'Nhịp Thở · Chất lượng không khí Đà Nẵng', description: 'Số đo và dự báo bụi mịn tại Thanh Khê.'};
export default function RootLayout({children}: {children: React.ReactNode}) {
  return <html lang="vi" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{__html:"try{if(localStorage.getItem('@nhiptho/theme')==='light')document.documentElement.dataset.theme='light'}catch{}"}}/></head>
    <body>{children}</body>
  </html>;
}
