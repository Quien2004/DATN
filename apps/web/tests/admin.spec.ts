import {test,expect} from '@playwright/test';
const user={login:'operator',role:'admin',expires:Math.floor(Date.now()/1000)+3600};

test('Không hiển thị báo cáo cho tới khi xác thực; lọc và mô phỏng riêng',async({page})=>{
  let signedIn=false;
  await page.route('**/api/v1/admin/**',async route=>{
    const req=route.request();
    expect(req.headers().authorization).toBeUndefined();
    if(req.url().endsWith('/auth/session'))return route.fulfill({json:{user:signedIn?user:null,setup:false}});
    if(req.url().endsWith('/auth/logout')){signedIn=false;return route.fulfill({json:{signedOut:true}})}
    if(req.url().endsWith('/auth/login')){
      expect(req.headers()['x-nhiptho']).toBe('admin');
      signedIn=req.postDataJSON().password==='browser-fixture';
      if(signedIn)return route.fulfill({json:user});
    }
    if(!signedIn)return route.fulfill({status:401,json:{detail:'Không có quyền quản trị'}});
    if(req.url().endsWith('/capabilities'))return route.fulfill({json:{source:'postgres',simulation:[3]}});
    if(req.url().endsWith('/metrics'))return route.fulfill({json:[{model:'xgb',horizon_hours:'3',mae:'2.45',rmse:'3.8',r2:'0.6',high_pm25_n:'55'}]});
    if(req.url().includes('/hourly?'))return route.fulfill({json:[{hour:7,minutes:55,pm25:28.2,pm10:50,temp:30,hum:70,flagged:4,gap:0}]});
    return route.fulfill({json:[{horizon:3,pm:20,aqi:70}]});
  });
  await page.route('**/api/v1/stations/**',r=>r.fulfill({json:{status:'normal',forecasts:[],chart:[]}}));
  await page.goto('/admin');
  await page.getByLabel('Tên đăng nhập hoặc email').fill('operator');
  const password=page.getByLabel('Mật khẩu',{exact:true});
  const login=page.getByRole('button',{name:'Đăng nhập',exact:true});
  await password.fill('wrong');await login.click();
  await expect(page.getByRole('alert').filter({hasText:'Không có quyền'})).toBeVisible();
  await expect(page.getByText('Đánh giá mô hình')).toHaveCount(0);
  await password.fill('browser-fixture');await login.click();
  await expect(page.getByText('2.450')).toBeVisible();
  await page.reload();
  await expect(page.getByText('2.450')).toBeVisible();
  await page.getByText('Xem dữ liệu').click();await expect(page.getByText('28,2')).toBeVisible();
  await page.getByText('Chạy mô phỏng').click();await expect(page.getByText(/AQI 70/)).toBeVisible();
  await page.getByText('Đăng xuất').click();await expect(password).toBeVisible();
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('browser-fixture');
});

test('Chế độ trạm: không cần báo cáo để đăng nhập, không tạo số liệu QC',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.route('**/api/v1/admin/**',route=>{
    const req=route.request();
    if(req.url().endsWith('/auth/session'))return route.fulfill({json:{user:{...user,role:'viewer'},setup:false}});
    if(req.url().endsWith('/capabilities'))return route.fulfill({json:{source:'station',simulation:[]}});
    if(req.url().endsWith('/metrics'))return route.fulfill({status:503,json:{detail:'Thiếu báo cáo đánh giá'}});
    return route.fulfill({json:[{hour:8,minutes:45,pm25:11.5,gap:2}]});
  });
  await page.route('**/api/v1/stations/**',r=>r.fulfill({json:{status:'normal',forecasts:[],chart:[]}}));
  await page.goto('/admin');
  await expect(page.getByText(/Chỉ xem/)).toBeVisible();
  await expect(page.getByText('11,5')).toBeVisible();
  await expect(page.getByText('Tải CSV theo bộ lọc')).toHaveCount(0);
  await expect(page.locator('#simulate')).toHaveCount(0);
  await expect(page.getByText(/Thiếu báo cáo đánh giá/)).toBeVisible();
  await expect(page.getByRole('columnheader',{name:'Phút có cờ QC'})).toHaveCount(0);
  await expect(page.getByText('Chạy mô phỏng')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('#hourly .scroll').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.getByLabel('Từ giờ').fill('18');
  await page.getByLabel('Đến giờ').fill('12');
  await page.getByText('Xem dữ liệu').click();
  await expect(page.getByText(/Giờ bắt đầu phải/)).toBeVisible();
  await expect(page.getByText('Tải CSV theo bộ lọc')).toHaveCount(0);
});

test('Tạo tài khoản đầu tiên: xác nhận mật khẩu và thu hồi phiên',async({page})=>{
  await page.setViewportSize({width:360,height:800});
  let setup=true,signedIn=false;
  await page.route('**/api/v1/admin/**',route=>{
    const path=route.request().url();
    if(path.endsWith('/session'))return route.fulfill({json:{setup,user:signedIn?user:null}});
    if(path.endsWith('/setup')){setup=false;return route.fulfill({json:{created:true}})}
    if(path.endsWith('/login')){signedIn=true;return route.fulfill({json:user})}
    if(path.endsWith('/capabilities'))return route.fulfill({json:{source:'station',simulation:[]}});
    if(path.endsWith('/metrics'))return route.fulfill({json:[]});
    signedIn=false;
    return route.fulfill({status:401,json:{detail:'Hết phiên'}});
  });
  await page.route('**/api/v1/stations/**',r=>r.fulfill({json:{status:'normal',forecasts:[],chart:[]}}));
  await page.goto('/admin/login');
  await page.getByLabel('Tên đăng nhập hoặc email').fill('operator');
  await page.getByLabel('Mật khẩu',{exact:true}).fill('browser-fixture');
  await page.getByLabel('Nhập lại mật khẩu').fill('not-the-same');
  await page.getByText('Tạo tài khoản',{exact:true}).click();
  await expect(page.getByText('Hai mật khẩu chưa khớp.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByLabel('Nhập lại mật khẩu').fill('browser-fixture');
  await page.getByText('Tạo tài khoản',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Đăng nhập',exact:true})).toBeVisible();
  await expect(page.getByLabel('Nhập lại mật khẩu')).toHaveCount(0);
});
