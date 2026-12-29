import {test,expect} from '@playwright/test';

test.beforeEach(async({page})=>{
  await page.route('**/api/v1/stations/node01/*',r=>r.fulfill({json:{latest:null,status:'normal',forecasts:[],history:[]}}));
  await page.addInitScript(()=>{
    if(sessionStorage.getItem('seed'))return;
    sessionStorage.setItem('seed','1');
    localStorage.setItem('@nhiptho/profile',JSON.stringify({name:'Bình',outings:[],saved:true}));
    localStorage.setItem('@nhiptho/chat',JSON.stringify([{text:'Tin cũ',at:Date.now()}]));
    localStorage.setItem('@nhiptho/inbox-v1',JSON.stringify([{id:'1',title:'Thông báo cũ',at:Date.now()-5000}]));
  });
});
test('Hồ sơ cũ, lịch lặp, trợ lý và hộp thư',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/#profile');
  await expect(page.getByLabel('Tên hiển thị')).toHaveValue('Bình');
  await page.getByText('Chữ lớn').click();
  await page.getByText('Lịch trình',{exact:true}).click();
  await page.getByPlaceholder('Đi bộ').fill('Đạp xe');
  await page.getByLabel('T2').check();
  await page.getByRole('button',{name:'Thêm hoạt động'}).click();
  await expect(page.getByText('Đạp xe',{exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Đạp xe',{exact:true})).toBeVisible();
  await page.getByText('Sửa',{exact:true}).click();
  await page.getByPlaceholder('Đi bộ').fill('Đi bộ');
  await page.getByText('Lưu thay đổi').click();
  await expect(page.getByText('Đi bộ',{exact:true})).toBeVisible();
  await page.getByText('Ghi nhật ký').click();
  await expect(page.getByText(/30 phút theo lịch/)).toBeVisible();
  await page.getByText('Trợ lý',{exact:true}).click();
  await expect(page.getByText('Tin cũ')).toBeVisible();
  await page.getByLabel('Câu hỏi').fill('AQI là gì?');
  await page.getByRole('button',{name:'Gửi'}).click();
  await expect(page.locator('.answer')).toHaveCount(2);
  await page.getByRole('button',{name:'Hộp thư'}).click();
  await expect(page.getByText('Thông báo cũ')).toBeVisible();
  await page.getByText('Đánh dấu đã đọc').click();
  await expect(page.getByText('Đánh dấu chưa đọc')).toBeVisible();
});
test('Không ghi đè hồ sơ hỏng',async({page})=>{
  await page.goto('/');await page.evaluate(()=>localStorage.setItem('@nhiptho/profile','{'));
  await page.goto('/#profile');await page.reload();
  await expect(page.getByText(/Bản gốc chưa bị ghi đè/)).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('@nhiptho/profile'))).toBe('{');
});
test('Từ chối Web Push không chặn trang',async({page})=>{
  await page.addInitScript(()=>{Notification.requestPermission=async()=>'denied'});
  await page.goto('/#inbox');
  await page.getByRole('button',{name:'Bật thông báo'}).click();
  await expect(page.getByText(/chưa cấp quyền/)).toBeVisible();
  await page.getByRole('button',{name:'Tổng quan'}).click();
  await expect(page.getByTestId('aqi')).toBeVisible();
});
