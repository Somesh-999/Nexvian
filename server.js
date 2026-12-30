require('node:dns').setServers(['8.8.8.8','1.1.1.1']);
const express=require('express'),mongoose=require('mongoose'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),crypto=require('crypto'),helmet=require('helmet'),limit=require('express-rate-limit');
const E=process.env;
if(E.DNS_SERVERS)require('node:dns').setServers(E.DNS_SERVERS.split(','));
if(!E.JWT_SECRET||!E.MONGO_URI)throw new Error('Set MONGO_URI and JWT_SECRET in .env');

const {Schema,model}=mongoose;

const User=model('User',new Schema({
  name:{type:String,required:true,maxlength:60},
  email:{type:String,required:true,unique:true,lowercase:true,match:/^\S+@\S+\.\S+$/},
  password:{type:String,required:true},
  role:{type:String,enum:['customer','admin'],default:'customer'},
  photo:{type:String,default:''},
  phone:{type:String,default:'',maxlength:20},
  profession:{type:String,default:'',maxlength:80},
  address:{type:String,default:'',maxlength:200},
  city:{type:String,default:'',maxlength:60},
  state:{type:String,default:'',maxlength:60}
}));

const Product=model('Product',new Schema({
  name:{type:String,required:true},
  category:{type:String,required:true},
  description:{type:String,required:true},
  price:{type:Number,required:true,min:1},
  stock:{type:Number,required:true,min:0},
  image:{type:String,default:''},
  rating:{type:Number,default:0},
  reviews:[{
    user:Schema.Types.ObjectId,
    name:String,
    stars:{type:Number,required:true,min:1,max:5},
    text:{type:String,required:true,maxlength:500}
  }]
}));

const STATUS=['Pending','Packed','Shipped','Delivered','Paid','Cancelled','Refund needed'];

const Order=model('Order',new Schema({
  user:{type:Schema.Types.ObjectId,ref:'User'},
  items:[{product:Schema.Types.ObjectId,name:String,price:Number,qty:Number}],
  total:Number,
  address:{type:String,required:true,minlength:10},
  status:{type:String,enum:STATUS,default:'Pending'},
  rzpOrder:String,
  paymentId:String
},{timestamps:true}));

const app=express();
app.use(helmet({contentSecurityPolicy:false,crossOriginEmbedderPolicy:false,crossOriginOpenerPolicy:false}),express.json({limit:'5mb'}),express.static('public'));
app.use('/api/auth',limit({windowMs:9e5,limit:30}));

const fail=(res,msg,code=400)=>res.status(code).json({error:msg});

const auth=async(req,res,next)=>{
  try{const {id}=jwt.verify((req.headers.authorization||'').slice(7),E.JWT_SECRET);req.user=await User.findById(id);}catch{}
  req.user?next():fail(res,'Please sign in',401);
};
const admin=[auth,(req,res,next)=>req.user.role==='admin'?next():fail(res,'Admins only',403)];
const session=u=>({token:jwt.sign({id:u.id},E.JWT_SECRET,{expiresIn:'7d'}),user:{id:u.id,name:u.name,email:u.email,role:u.role,photo:u.photo}});

app.post('/api/auth/register',async(req,res)=>{
  const {name,email,password}=req.body;
  if(String(password||'').length<8)return fail(res,'Password needs at least 8 characters');
  res.json(session(await User.create({name,email,password:await bcrypt.hash(String(password),12)})));
});

app.post('/api/auth/login',async(req,res)=>{
  const u=await User.findOne({email:String(req.body.email).toLowerCase()});
  if(!u||!await bcrypt.compare(String(req.body.password),u.password))return fail(res,'Wrong email or password',401);
  res.json(session(u));
});

app.get('/api/products',async(req,res)=>{
  const {q,category,min,max,sort,instock}=req.query,f={};
  if(q)f.name={$regex:String(q).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'};
  if(category)f.category=String(category);
  if(+min||+max)f.price={...(+min?{$gte:+min}:{}),...(+max?{$lte:+max}:{})};
  if(instock==='1')f.stock={$gt:0};
  const by={low:{price:1},high:{price:-1},top:{rating:-1}}[sort]||{_id:-1};
  res.json({items:await Product.find(f).sort(by).select('-reviews').limit(100),categories:await Product.distinct('category')});
});

app.get('/api/products/:id',async(req,res)=>{
  const p=await Product.findById(req.params.id);
  p?res.json(p):fail(res,'Product not found',404);
});

app.post('/api/products/:id/reviews',auth,async(req,res)=>{
  const p=await Product.findById(req.params.id);if(!p)return fail(res,'Product not found',404);
  if(!await Order.exists({user:req.user._id,'items.product':p._id,status:{$in:['Paid','Packed','Shipped','Delivered']}}))return fail(res,'Only buyers can review this product',403);
  p.reviews=p.reviews.filter(r=>String(r.user)!==req.user.id);
  p.reviews.push({user:req.user._id,name:req.user.name,stars:req.body.stars,text:req.body.text});
  p.rating=p.reviews.reduce((s,r)=>s+r.stars,0)/p.reviews.length;
  await p.save();res.json(p);
});

async function razorpay(body){
  const r=await fetch('https://api.razorpay.com/v1/orders',{
    method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(E.RAZORPAY_KEY_ID+':'+E.RAZORPAY_KEY_SECRET).toString('base64')},
    body:JSON.stringify(body)
  });
  if(!r.ok)throw Object.assign(new Error('Payment gateway rejected the request. Check your Razorpay test keys.'),{status:502});
  return r.json();
}
app.post('/api/demo-checkout',auth,async(req,res)=>{
  const items=[];
  for(const i of [].concat(req.body.items||[])){
    const p=await Product.findById(i.id),qty=Math.floor(+i.qty);
    if(!p||!(qty>0)||p.stock<qty)return fail(res,`Not enough stock for ${p?.name||'an item'}`);
    items.push({product:p._id,name:p.name,price:p.price,qty});
  }
  if(!items.length)return fail(res,'Your cart is empty');
  const o=new Order({user:req.user._id,items,total:items.reduce((s,i)=>s+i.price*i.qty,0),address:req.body.address,status:'Paid'});
  await o.validate();
  for(const i of o.items){
    const r=await Product.updateOne({_id:i.product,stock:{$gte:i.qty}},{$inc:{stock:-i.qty}});
    if(!r.modifiedCount){o.status='Refund needed';}
  }
  await o.save();
  res.json(o);
});
app.post('/api/order',auth,async(req,res)=>{
  const items=[];
  for(const i of [].concat(req.body.items||[])){
    const p=await Product.findById(i.id),qty=Math.floor(+i.qty);
    if(!p||!(qty>0)||p.stock<qty)return fail(res,`Not enough stock for ${p?.name||'an item'}`);
    items.push({product:p._id,name:p.name,price:p.price,qty});
  }
  if(!items.length)return fail(res,'Your cart is empty');
  if(String(req.body.address||'').trim().length<10)return fail(res,'Please enter a full delivery address');
  const o=new Order({
    user:req.user._id,
    items,
    total:items.reduce((s,i)=>s+i.price*i.qty,0),
    address:req.body.address,
    status:'Pending',
    paymentMethod:'COD'
  });
  await o.validate();
  for(const i of o.items){
    const r=await Product.updateOne({_id:i.product,stock:{$gte:i.qty}},{$inc:{stock:-i.qty}});
    if(!r.modifiedCount)o.status='Cancelled';
  }
  await o.save();
  res.json(o);
});
app.post('/api/checkout',auth,async(req,res)=>{
  const items=[];
  for(const i of [].concat(req.body.items||[])){
    const p=await Product.findById(i.id),qty=Math.floor(+i.qty);
    if(!p||!(qty>0)||p.stock<qty)return fail(res,`Not enough stock for ${p?.name||'an item'}`);
    items.push({product:p._id,name:p.name,price:p.price,qty});
  }
  if(!items.length)return fail(res,'Your cart is empty');
  const o=new Order({user:req.user._id,items,total:items.reduce((s,i)=>s+i.price*i.qty,0),address:req.body.address});
  await o.validate();
  const rz=await razorpay({amount:Math.round(o.total*100),currency:'INR',receipt:o.id});
  o.rzpOrder=rz.id;await o.save();
  res.json({key:E.RAZORPAY_KEY_ID,order_id:rz.id,amount:rz.amount});
});

app.post('/api/verify',auth,async(req,res)=>{
  const {razorpay_order_id:oid,razorpay_payment_id:pid,razorpay_signature:sig}=req.body;
  const want=crypto.createHmac('sha256',E.RAZORPAY_KEY_SECRET).update(oid+'|'+pid).digest('hex');
  if(String(sig).length!==want.length||!crypto.timingSafeEqual(Buffer.from(String(sig)),Buffer.from(want)))return fail(res,'Payment could not be verified');
  const o=await Order.findOneAndUpdate({rzpOrder:String(oid),user:req.user._id,status:'Pending'},{status:'Paid',paymentId:pid},{new:true});
  if(!o)return fail(res,'Order not found or already processed');
  for(const i of o.items){
    const r=await Product.updateOne({_id:i.product,stock:{$gte:i.qty}},{$inc:{stock:-i.qty}});
    if(!r.modifiedCount){o.status='Refund needed';await o.save();}
  }
  res.json(o);
});

app.get('/api/orders',auth,async(req,res)=>res.json(await Order.find({user:req.user._id}).sort('-createdAt')));

app.get('/api/profile',auth,async(req,res)=>{
  const orders=await Order.find({user:req.user._id});
  res.json({
    user:{
      id:req.user.id,name:req.user.name,email:req.user.email,role:req.user.role,
      photo:req.user.photo||'',phone:req.user.phone||'',profession:req.user.profession||'',
      address:req.user.address||'',city:req.user.city||'',state:req.user.state||''
    },
    orders:orders.length,
    spent:orders.filter(o=>!['Pending','Cancelled','Refund needed'].includes(o.status)).reduce((s,o)=>s+o.total,0)
  });
});

app.put('/api/profile',auth,async(req,res)=>{
  const {name,photo,phone,profession,address,city,state,currentPassword,newPassword}=req.body;
  if(name)req.user.name=String(name).slice(0,60);
   if(photo!==undefined){
    if(!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(String(photo))&&!/^https?:\/\//.test(String(photo))&&String(photo)!=='')return fail(res,'Invalid image format');
    req.user.photo=String(photo);
  }
  if(phone!==undefined)req.user.phone=String(phone).slice(0,20);
  if(profession!==undefined)req.user.profession=String(profession).slice(0,80);
  if(address!==undefined)req.user.address=String(address).slice(0,200);
  if(city!==undefined)req.user.city=String(city).slice(0,60);
  if(state!==undefined)req.user.state=String(state).slice(0,60);
  if(newPassword){
    if(String(newPassword).length<8)return fail(res,'New password needs at least 8 characters');
    if(!await bcrypt.compare(String(currentPassword||''),req.user.password))return fail(res,'Current password is wrong');
    req.user.password=await bcrypt.hash(String(newPassword),12);
  }
  await req.user.save();
  res.json({user:{
    id:req.user.id,name:req.user.name,email:req.user.email,role:req.user.role,
    photo:req.user.photo||'',phone:req.user.phone||'',profession:req.user.profession||'',
    address:req.user.address||'',city:req.user.city||'',state:req.user.state||''
  }});
});

app.get('/api/admin',admin,async(req,res)=>{
  const [orders,users,products]=await Promise.all([
    Order.find().sort('-createdAt').populate('user','name email'),
    User.find().select('-password'),
    Product.find().select('-reviews')
  ]);
  const paid=orders.filter(o=>!['Pending','Cancelled','Refund needed'].includes(o.status)),sold={},days={};
  for(const o of paid){
    const d=o.createdAt.toISOString().slice(0,10);
    days[d]=(days[d]||0)+o.total;
    for(const i of o.items)sold[i.name]=(sold[i.name]||0)+i.qty;
  }
  res.json({
    orders,users,products,statuses:STATUS,
    revenue:paid.reduce((s,o)=>s+o.total,0),
    sales:paid.length,
    days:Object.entries(days).sort().slice(-7),
    top:Object.entries(sold).sort((a,b)=>b[1]-a[1]).slice(0,5),
    low:products.filter(p=>p.stock<5).map(p=>p.name)
  });
});

const fields=({name,category,description,price,stock,image})=>({name,category,description,price,stock,image});

app.post('/api/admin/products',admin,async(req,res)=>res.json(await Product.create(fields(req.body))));
app.put('/api/admin/products/:id',admin,async(req,res)=>res.json(await Product.findByIdAndUpdate(req.params.id,fields(req.body),{runValidators:true})));
app.delete('/api/admin/products/:id',admin,async(req,res)=>res.json(await Product.findByIdAndDelete(req.params.id)));
app.put('/api/admin/orders/:id',admin,async(req,res)=>{
  const status=String(req.body.status);
  if(status==='Paid'){
    const cur=await Order.findById(req.params.id);
    if(!cur||cur.status!=='Delivered')return fail(res,'Payment can only be marked Paid after Delivered');
  }
  res.json(await Order.findByIdAndUpdate(req.params.id,{status},{runValidators:true}));
});

app.put('/api/admin/users/:id',admin,async(req,res)=>{
  if(req.params.id===req.user.id)return fail(res,'You cannot change your own role');
  await User.findByIdAndUpdate(req.params.id,{role:String(req.body.role)},{runValidators:true});
  res.json({ok:true});
});

app.use('/api',(req,res)=>fail(res,'Not found',404));

app.use((err,req,res,next)=>{
  if(err.code===11000)return fail(res,'That email is already registered');
  if(['ValidationError','CastError'].includes(err.name))return fail(res,err.message);
  console.error(err);
  fail(res,err.status?err.message:'Something went wrong. Try again.',err.status||500);
});

const SEED=[
  ['Aether Headphones','Audio','Wireless over-ear sound with active noise cancelling.',12999,20,'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=800&q=80'],
  ['Pulse Buds','Audio','Pocket-size earbuds with a 30 hour case.',4999,35,'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=800&q=80'],
  ['Echo Speaker','Audio','360° room-filling Bluetooth speaker with deep bass.',6999,22,'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=800&q=80'],
  ['Studio Mic','Audio','USB-C condenser microphone for streaming and calls.',8999,14,'https://images.unsplash.com/photo-1590602847861-f357a9332bbc?auto=format&fit=crop&w=800&q=80'],
  ['Vinyl Deck','Audio','Belt-drive turntable with built-in preamp.',24999,6,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSc1AQfwU1ngXXXrQQ2-tWRyzE333KBrKz70uxsMJJnsOlefKd-EOdortg&s=10'],
  ['Soundbar Mini','Audio','Compact 2.1 soundbar with wireless subwoofer.',15499,11,'https://images.unsplash.com/photo-1545454675-3531b543be5d?auto=format&fit=crop&w=800&q=80'],
  ['Orbit Watch','Wearables','AMOLED smartwatch with health tracking.',8999,15,'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80'],
  ['Halo Ring','Wearables','Titanium sleep and recovery ring.',15999,4,'https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=800&q=80'],
  ['Trail Band','Wearables','Rugged fitness band with 14-day battery.',3499,40,'https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?auto=format&fit=crop&w=800&q=80'],
  ['Aura Glasses','Wearables','Audio sunglasses with open-ear speakers.',11999,9,'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=800&q=80'],
  ['Pulse Clip','Wearables','Clip-on heart-rate monitor for workouts.',799,30,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTk3xjozJNt2VCQs1PZMUimH3tKy_rkOp1p5yxMVfsc-VHRXUZR7QiRRg&s=10'],
  ['Flux Keyboard','Desk','Low-profile mechanical keyboard.',7499,18,'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=800&q=80'],
  ['Nova Lamp','Desk','Dimmable light bar for late sessions.',2999,40,'https://ii1.pepperfry.com/media/catalog/product/t/w/1100x1210/twisted-raffia-loom-lamp-twisted-raffia-loom-lamp-kieuum.jpg'],
  ['Glide Mouse','Desk','Wireless ergonomic mouse with 8K DPI.',1499,25,'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=800&q=80'],
  ['Beam Monitor','Desk','27" 4K IPS monitor with USB-C hub.',32999,7,'https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=800&q=80'],
  ['Stack Stand','Desk','Aluminium laptop stand with cable routing.',2999,50,'https://m.media-amazon.com/images/I/51YgTdsKh7L._AC_UF1000,1000_QL80_.jpg'],
  ['Drift Mat','Desk','Extended desk mat with stitched edges.',699,60,'https://m.media-amazon.com/images/I/61aVe5AVeML._AC_UF1000,1000_QL80_.jpg'],
  ['Core Hub','Desk','7-in-1 USB-C hub with HDMI and SD.',3499,28,'https://images.unsplash.com/photo-1625842268584-8f3296236761?auto=format&fit=crop&w=800&q=80'],
  ['Snap Charger','Accessories','Magnetic wireless charging pad, 15W.',1299,45,'https://images.unsplash.com/photo-1591290619618-904f6dd935e3?auto=format&fit=crop&w=800&q=80'],
  ['Loop Cable','Accessories','Braided USB-C cable, 2m, 100W.',899,120,'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=800&q=80'],
  ['Trek Backpack','Accessories','Water-resistant 22L laptop backpack.',5999,20,'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80'],
  ['Field Bottle','Accessories','Insulated steel bottle, 750ml.',1499,70,'https://m.media-amazon.com/images/I/61+ZbJsIuJL._AC_UF894,1000_QL80_.jpg'],
  ['Pocket Tripod','Accessories','Magnetic mini tripod for phones.',1999,55,'https://www.designinfo.in/wp-content/uploads/2022/09/Mini-Desktop-Tripod-Foldable-Hand-Grip-with-14-Screw-Mount-9.webp'],
  ['Slate Wallet','Accessories','RFID-blocking slim card wallet.',499,48,'https://images.unsplash.com/photo-1627123424574-724758594e93?auto=format&fit=crop&w=800&q=80'],
  ['Glow Cube','Smart Home','Ambient smart cube lamp, 16M colors.',3499,32,'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=800&q=80'],
  ['Sense Plug','Smart Home','Wi-Fi smart plug with energy tracking.',1299,90,'https://images.unsplash.com/photo-1544724569-5f546fd6f2b5?auto=format&fit=crop&w=800&q=80'],
  ['Canon Camera','Smart Home','Indoor security camera with 2K HDR.',19999,16,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQUB-piB5nQvzUhUsnvU4ToILKkoPGl06yPuGokk9NO1Dw30Jh-nCSfTNk&s=10'],
  ['Air Sensor','Smart Home','Air quality monitor with CO₂ tracking.',8499,10,'https://www.ms-motorservice.com/Articles/media/corporate_content/technipedia/V_Wie_einen_Miniampermeter_anwenden/V_Wie_funktioniert_ein_Luftmassensensor/3789/image-thumb__3789__small-stage/Pi1.a09ac4f9.jpg'],
  ['Ripple Speaker','Smart Home','Voice-controlled smart speaker.',5499,24,'https://images.unsplash.com/photo-1543512214-318c7553f230?auto=format&fit=crop&w=800&q=80'],
  ['Dawn Bulb','Smart Home','Wi-Fi smart bulb, warm-to-cool white.',999,150,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTZJ_M-9HgmEFxXV8J0L6h3kpPY4oqyKXJuBPiVM9aB0rnD5IyFau9bKb0&s=10'],
  ['Pro Controller','Gaming','Wireless pro game controller with back paddles.',5999,26,'https://images.unsplash.com/photo-1600080972464-8e5f35f63d08?auto=format&fit=crop&w=800&q=80'],
  ['Arc Mouse','Gaming','Ultra-light 26g wireless gaming mouse, 26K DPI.',7499,18,'https://images.unsplash.com/photo-1527814050087-3793815479db?auto=format&fit=crop&w=800&q=80'],
  ['Hyper Keys','Gaming','Hot-swappable 75% gaming keyboard, RGB.',2999,12,'https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&w=800&q=80'],
  ['Vortex Headset','Gaming','Low-latency wireless gaming headset with mic.',8999,15,'https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?auto=format&fit=crop&w=800&q=80'],
  ['Stream Deck','Gaming','Customisable 15-key control pad for creators.',11999,9,'https://images.unsplash.com/photo-1598550476439-6847785fcea6?auto=format&fit=crop&w=800&q=80'],
  ['Wave Ring Light','Audio','Bi-color LED ring light with phone mount.',2799,44,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcT07by9B1ezyObHmembu1jSmaN662baUd1MIpAMKNngzc9ecAENnuxLB-m5&s=10'],
  ['Quiet ANC Max','Audio','Flagship over-ear ANC headphones, 60h battery.',19999,8,'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=800&q=80'],
  ['Sonic Boom','Audio','Portable rugged bass speaker, IP67 waterproof.',4499,33,'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=800&q=80'],
  ['Slim Watch','Wearables','Minimalist hybrid smartwatch, 30-day battery.',6499,21,'https://images.unsplash.com/photo-1524805444758-089113d48a6d?auto=format&fit=crop&w=800&q=80'],
  ['Pulse Earbuds','Wearables','Open-ear sport earbuds with ear hooks.',3799,37,'https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=800&q=80'],
  ['Zen Mat','Wearables','Self-cleaning yoga mat with alignment marks.',999,29,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRZKYwFDSeBayZDBu9CyXzgQpMbv7uW3CS4iQJQN7acgA&s=10'],
  ['4K Webcam','Desk','Auto-framing 4K webcam with dual mics.',9499,13,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQICkGnSWDuUVcAY5DAefKoXsi01MaH7JkhokKHTElhElrd_8qw6md4xyw&s=10'],
  ['Desk Organizer','Desk','Modular magnetic pen, phone and card dock.',2199,64,'https://images.unsplash.com/photo-1497215728101-856f4ea42174?auto=format&fit=crop&w=800&q=80'],
  ['Portable SSD','Desk','1TB NVMe portable SSD, 2000MB/s USB-C.',8999,27,'https://m.media-amazon.com/images/I/71bBCTIvIIL.jpg'],
  ['Key Caps','Accessories','Artisan PBT keycap set, 120 keys.',2499,42,'https://m.media-amazon.com/images/I/61SzG853uTL._AC_UF1000,1000_QL80_.jpg'],
  ['Cable Bag','Accessories','Waterproof tech organizer pouch.',1899,58,'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80'],
  ['Tech Pouch','Accessories','Compact grey tech pouch with mesh pockets.',2199,50,'https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=800&q=80'],
  ['Smart Lock','Smart Home','Fingerprint deadbolt with app access.',1199,8,'https://images.unsplash.com/photo-1558002038-1055907df827?auto=format&fit=crop&w=800&q=80'],
  ['Robot Vac','Smart Home','LiDAR robot vacuum and mop combo.',15999,6,'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRTNPfhY4R2fbADz_gAcM2n-EVjKPFHPAHznAtRQInQGmX0xpQJOpA7-LJB&s=10'],
  ['Aroma Diffuser','Smart Home','Ultrasonic smart aroma diffuser with timer.',999,45,'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=800&q=80']
].map(([name,category,description,price,stock,image])=>({name,category,description,price,stock,image}));

let ready = false;
async function init() {
  if (ready) return;
  await mongoose.connect(E.MONGO_URI);
  if (E.ADMIN_EMAIL && E.ADMIN_PASSWORD && !await User.exists({ email: E.ADMIN_EMAIL.toLowerCase() })) {
    await User.create({ name: 'Admin', email: E.ADMIN_EMAIL, password: await bcrypt.hash(E.ADMIN_PASSWORD, 12), role: 'admin' });
  }
  for (const p of SEED) {
    const existing = await Product.findOne({ name: p.name });
    if (!existing) await Product.create(p);
    else await Product.updateOne({ _id: existing._id }, { $set: { image: p.image } });
  }
  ready = true;
}

// Vercel serverless handler
module.exports = async (req, res) => {
  await init();
  return app(req, res);
};

// Local dev
if (process.env.VERCEL !== '1') {
  init().then(() => {
    app.listen(E.PORT || 3000, () => console.log('NEXVIAN on http://localhost:' + (E.PORT || 3000)));
  });
}
