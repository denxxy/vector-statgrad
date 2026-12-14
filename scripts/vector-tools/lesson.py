"""A fixed Manim scene with numeric parameters and no generated Python."""
import json, sys, tempfile, pathlib, os
import numpy as np
from manim import Scene, Axes, Dot, Text, Create, FadeIn, MoveAlongPath, TracedPath, UP, DOWN, tempconfig

data=json.load(sys.stdin)
coefs=data['coefficients']
if not 1<=len(coefs)<=7 or not all(np.isfinite(v) and abs(v)<1e7 for v in coefs): raise ValueError()
fn=lambda t: float(np.polyval(coefs,t))
xs=np.linspace(-4,4,161)
ys=[fn(t) for t in xs]
step=max(1,int(np.ceil(max(map(abs,ys))/3)))
class Plot(Scene):
    def construct(self):
        title=Text('y = '+data['function'].replace('**','^').replace('*','·'),font='DejaVu Sans',font_size=31,color='#192c50')
        if title.width>11: title.scale_to_fit_width(11)
        title.to_edge(UP,buff=.32)
        axes=Axes(x_range=[-4.5,4.5,1],y_range=[-3.3*step,3.3*step,step],x_length=10.4,y_length=5.1,
                  axis_config={'color':'#7183a5','stroke_width':2,'tip_width':.15,'tip_height':.18}).shift(.18*DOWN)
        self.play(FadeIn(title),Create(axes),run_time=.65)
        labels=[]
        for i in [-4,-2,0,2,4]:
            labels.append(Text(str(i),font_size=18,color='#43587c').next_to(axes.c2p(i,0),DOWN,buff=.14))
        for i in [-2,2]:
            labels.append(Text(str(i*step),font_size=18,color='#43587c').next_to(axes.c2p(0,i*step),[-1,0,0],buff=.12))
        self.add(*labels)
        path=axes.plot(fn,x_range=[-4,4,.03],color='#2359d5',stroke_width=5)
        dot=Dot(path.get_start(),color='#e36a35',radius=.10)
        trail=TracedPath(dot.get_center,stroke_width=5,stroke_color='#2359d5')
        self.add(trail,dot)
        self.play(MoveAlongPath(dot,path),run_time=3.5)
        self.remove(trail,dot)
        self.add(path)
        self.wait(.9)
with tempfile.TemporaryDirectory() as work:
    os.chdir(work)
    with tempconfig(dict(media_dir=work,pixel_width=768,pixel_height=432,frame_rate=20,background_color='#f7f9ff',
                         progress_bar='none',verbosity='ERROR',disable_caching=True,format='mp4')):
        scene=Plot()
        scene.render()
        pathlib.Path(sys.argv[1]).write_bytes(pathlib.Path(scene.renderer.file_writer.movie_file_path).read_bytes())
