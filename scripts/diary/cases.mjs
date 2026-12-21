// Exercise ordering across calendar boundaries, format selection and content decoding.
export const cases=[];
const dates=['1999/12/31','2000/02/29','2001/02/28','2004/03/01','2010/04/30',
  '2015/12/31','2016/01/01','2019/03/10','2020/02/29','2021/11/07','2023/01/31','2024/02/29',
  '1970/01/01','1999/01/01','2000/01/01','2000/02/28','2000/03/01','2016/02/29',
  '2020/12/31','2021/01/01','2023/02/28','2023/03/01','2024/02/28','2024/03/01'];
for(const day of dates){
  for(const markdown of [true,false]){
    for(const layout of ['txt','md','both']){
      for(const payload of ['# Review\n- [x] Finish','Café 東京 🌙\nSecond line','مرحبا\nשלום']){
        const preferred=markdown?'md':'txt';
        cases.push({day,markdown,layout,payload,expected:layout==='both'?preferred:layout});
      }
    }
  }
}
