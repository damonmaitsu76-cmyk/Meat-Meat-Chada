# Makes public/og-image.jpg, the picture shown when someone shares the site link.
# Run from the project root after changing the price or the text:
#   pip install pillow fonttools brotli
#   python scripts/og-image.py
# PRICE must match src/lib/price.js.
import glob, os, tempfile
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

PRICE = '₱299'
FONTS = 'node_modules/@fontsource-variable/'
TMP = tempfile.mkdtemp()

def font_file(pattern, axes, name):
    out = os.path.join(TMP, name + '.ttf')
    face = instancer.instantiateVariableFont(TTFont(glob.glob(FONTS + pattern)[0]), axes)
    face.flavor = None
    face.save(out)
    return out

DISPLAY = font_file('bricolage-grotesque/files/bricolage-grotesque-latin-wdth-normal.woff2', {'wdth': 75, 'wght': 800}, 'display')
# The peso sign is only in the latin-ext cut.
PESO = font_file('bricolage-grotesque/files/bricolage-grotesque-latin-ext-wdth-normal.woff2', {'wdth': 75, 'wght': 800}, 'peso')
SEMI = font_file('figtree/files/figtree-latin-wght-normal.woff2', {'wght': 600}, 'semi')
BOLD = font_file('figtree/files/figtree-latin-wght-normal.woff2', {'wght': 800}, 'bold')

W,H=1200,630
RED=(179,38,30); CHAR=(29,27,26); PAPER=(246,245,243); MUTE=(201,196,190); CTRL=(140,132,126)
img=Image.new('RGB',(W,H),RED); d=ImageDraw.Draw(img)
M=36; R=28
card=(M,M,W-M,H-M)
# charcoal ticket
mask=Image.new('L',(W,H),0); ImageDraw.Draw(mask).rounded_rectangle(card,R,fill=255)
img.paste(Image.new('RGB',(W,H),CHAR),(0,0),mask)
# sign photo on the left
sign=Image.open('src/assets/chada-sign.webp').convert('RGB')
pw=430; ph=H-2*M
sw,sh=sign.size
# the whole sign: fit the photo's width, keep the lower part where the lettering is
fit=sign.resize((pw,int(sh*pw/sw)),Image.LANCZOS)
off=fit.height-ph-6
photo=fit.crop((0,off,pw,off+ph))
pm=Image.new('L',(pw,ph),0); ImageDraw.Draw(pm).rounded_rectangle((0,0,pw+R,ph),R,fill=255)
img.paste(photo,(M,M),pm)
# perforation + notches
x=M+pw
for y in range(M+18,H-M-10,14): d.line([(x,y),(x,y+7)],fill=CTRL,width=3)
for cy in (M,H-M): d.ellipse((x-17,cy-17,x+17,cy+17),fill=RED)
# text
disp=lambda s: ImageFont.truetype(DISPLAY,s)
semi=lambda s: ImageFont.truetype(SEMI,s)
bold=lambda s: ImageFont.truetype(BOLD,s)
tx=x+52
d.text((tx,M+44),'UNLIMITED KOREAN GRILL  ·  TAGUM CITY',font=bold(22),fill=MUTE,spacing=0)
f=disp(132)
d.text((tx,M+78),'Meat Me',font=f,fill=PAPER)
d.text((tx,M+78+122),'at Chada',font=f,fill=PAPER)
# red pill button like the landing action
by=M+372
btn=bold(28); label='Reserve a table'
bw=d.textlength(label,font=btn)+64
d.rounded_rectangle((tx,by,tx+bw,by+64),12,fill=RED)
d.text((tx+32,by+15),label,font=btn,fill=(255,255,255))
# the price beside the button, big, with its words stacked next to it
px=tx+bw+30
sign_font=ImageFont.truetype(PESO,76)
d.text((px,by-6),PRICE[0],font=sign_font,fill=PAPER)
sw2=d.textlength(PRICE[0],font=sign_font)+2
d.text((px+sw2,by-6),PRICE[1:],font=disp(76),fill=PAPER)
pw2=sw2+d.textlength(PRICE[1:],font=disp(76))
d.text((px+pw2+14,by+6),'per person',font=semi(22),fill=MUTE)
d.text((px+pw2+14,by+34),'unlimited',font=semi(22),fill=MUTE)
# stub line
sy=H-M-78
for xx in range(tx,W-M-40,14): d.line([(xx,sy),(xx+7,sy)],fill=CTRL,width=2)
d.text((tx,sy+22),'Open daily 11 AM – 11 PM  ·  Rotary Park  ·  Scan the QR to order',font=semi(21),fill=PAPER)
img.save('public/og-image.jpg', quality=86, optimize=True, progressive=True)
print('public/og-image.jpg written')
