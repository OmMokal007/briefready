"""Original procedural risograph landscape. Rebuild with numpy and Pillow."""
import numpy as np
from PIL import Image

rng = np.random.default_rng(42)
h,w=1020,2560
y,x=np.mgrid[0:h,0:w]
u=x/w
img=np.zeros((h,w,3))+[245,249,255]
img+=np.minimum(y/600,1)[:,:,None]*[10,0,-20]
sun=np.hypot(x-357,y-444)<94
img[sun]=[255,179,106]
for i,color in enumerate([[205,223,251],[163,193,248],[112,159,241],[65,113,220],[32,74,188],[21,50,141]]):
    edge=np.array([390,495,572,701,800,914])[i]+(1-abs(2*u[0]-1)**1.6)*356
    edge+=54*np.sin(u[0]*14+i*2.1)+29*np.cos(u[0]*27+i*4)
    for k in range(4,12):
        n=2**k
        edge+=np.interp(u[0],np.linspace(0,1,n),rng.normal(size=n))*22*(16/n)**.55
    mask=y>edge
    img[mask]=color
    img[mask]+=np.minimum((y-edge)[mask,None]/200,1)*[15,12,4]
img+=rng.normal(size=(h,w,1))*np.where(img[:,:,0:1]<240,12,3)
Image.fromarray(img.clip(0,255).astype('uint8')).save('public/hills.webp',quality=90)
