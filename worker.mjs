async function order(request,env){
  if(request.method!=='POST')return new Response(null,{status:405});
  if(request.headers.get('origin')!==new URL(request.url).origin)return new Response(null,{status:403});
  let input;
  try{input=await request.json()}catch{return new Response(null,{status:400})}
  const {id,email,cart}=input||{};
  if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)||typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!cart||typeof cart!=='object'||Array.isArray(cart))return new Response(null,{status:400});
  const entries=Object.entries(cart);
  if(!entries.length||entries.length>catalog.length)return new Response(null,{status:400});
  const lines=[];
  for(const [key,quantity] of entries){
    const product=catalog[key];
    if(!/^\d+$/.test(key)||!product||!Number.isInteger(quantity)||quantity<1||quantity>99)return new Response(null,{status:400});
    lines.push({product:product.name,price:product.price,quantity});
  }
  const items=JSON.stringify(lines);
  const total=lines.reduce((sum,line)=>sum+line.price*line.quantity,0);
  await env.DB.prepare('INSERT INTO orders (id,email,items,total_toman) VALUES (?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,email,items,total).run();
  const saved=await env.DB.prepare('SELECT email,items FROM orders WHERE id=?').bind(id).first();
  if(saved?.email!==email||saved?.items!==items)return new Response(null,{status:409});
  return Response.json({id},{status:201});
}
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path==='/api/orders')return order(request,env);
  const asset=assets[path==='/'?'/index.html':path];
  if(!Array.isArray(asset))return new Response(null,{status:404});
  return new Response(Uint8Array.from(atob(asset[1]),c=>c.charCodeAt(0)),{headers:{'Content-Type':asset[0],'X-Content-Type-Options':'nosniff'}});
}};
