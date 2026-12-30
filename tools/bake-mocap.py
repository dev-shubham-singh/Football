# Bakes CMU motion-capture clips (free to use) into joint-angle tables for the game's skeleton.
# BVH files: github.com/una-dinosauria/cmu-mocap (07_01, 16_35, 09_01, 127_08, 11_01).
import sys, json, math, numpy as np

def parse(path):
    tok = open(path).read().split()
    i = 0; joints = []; stack = []
    names, parent, offset, chans = [], [], [], []
    while tok[i] != 'MOTION':
        t = tok[i]
        if t in ('ROOT','JOINT'):
            names.append(tok[i+1]); parent.append(stack[-1] if stack else -1); offset.append(None); chans.append([]); cur=len(names)-1; i+=2
        elif t=='End':
            names.append(names[stack[-1]]+'_end'); parent.append(stack[-1]); offset.append(None); chans.append([]); cur=len(names)-1; i+=2
        elif t=='{': stack.append(cur); i+=1
        elif t=='}': stack.pop(); i+=1
        elif t=='OFFSET': offset[stack[-1]]=np.array([float(x) for x in tok[i+1:i+4]]); i+=4
        elif t=='CHANNELS':
            n=int(tok[i+1]); chans[stack[-1]]=tok[i+2:i+2+n]; i+=2+n
        else: i+=1
    n=int(tok[i+2]); ft=float(tok[i+5]); data=np.array(tok[i+6:],float).reshape(n,-1)[1:]
    return names,parent,offset,chans,data,ft

def rot(axis,deg):
    a=math.radians(deg); c,s=math.cos(a),math.sin(a)
    if axis=='X': return np.array([[1,0,0],[0,c,-s],[0,s,c]])
    if axis=='Y': return np.array([[c,0,s],[0,1,0],[-s,0,c]])
    return np.array([[c,-s,0],[s,c,0],[0,0,1]])

def fk(path):
    names,parent,offset,chans,data,ft=parse(path)
    P=np.zeros((len(data),len(names),3))
    for f,row in enumerate(data):
        k=0; R=[None]*len(names)
        for j in range(len(names)):
            M=np.eye(3); t=offset[j].copy()
            for c in chans[j]:
                v=row[k]; k+=1
                if c.endswith('position'): t['XYZ'.index(c[0])]=v
                else: M=M@rot(c[0],v)
            p=parent[j]
            if p<0: P[f,j]=t; R[j]=M
            else: P[f,j]=P[f,p]+R[p]@t; R[j]=R[p]@M
    return {n:P[:,i] for i,n in enumerate(names)}, ft

SC = 0.84/15.26   # their leg length to ours
UP=np.array([0,1.0,0])

def angles(J, f, fwd):
    right=np.cross(fwd,UP)
    def comp(a,b):
        d=J[b][f]-J[a][f]; return d@fwd, d[1], d@right
    out={}
    for side,pre,s in (('R','Right',1),('L','Left',-1)):
        a,b,c=comp(pre+'UpLeg',pre+'Leg'); thigh=math.atan2(a,-b); abd=math.atan2(c,-b)
        a2,b2,_=comp(pre+'Leg',pre+'Foot'); shin=math.atan2(a2,-b2)
        a3,b3,_=comp(pre+'Foot',pre+'ToeBase'); foot=math.atan2(b3,math.hypot(a3,0.0) if a3>=0 else -abs(a3))
        out['thigh'+side]=[-abd*0.6,0,thigh]; out['shin'+side]=[0,0,min(0.0,shin-thigh)]
        out['_foot'+side]=foot; out['_shinW'+side]=shin
        ua=J[pre+'ForeArm'][f]-J[pre+'Arm'][f]; la=J[pre+'Hand'][f]-J[pre+'ForeArm'][f]
        p=math.atan2(ua@fwd,-ua[1]); spread=math.atan2((ua@right)*s,abs(ua[1])+1e-6 if ua[1]<0 else 0.2*np.linalg.norm(ua))
        spread=max(0.05,min(1.4,spread))
        bend=math.acos(max(-1,min(1,(ua@la)/(np.linalg.norm(ua)*np.linalg.norm(la)+1e-9))))
        out['arm'+side]=[-s*spread,0,p]; out['fore'+side]=[0,0,bend]
    a,b,_=comp('Hips','Neck'); out['spine']=[0,0,-math.atan2(a,b)*0.8]
    # Arms hang from the chest, so take the torso lean out of their swing.
    for side in 'RL': out['arm'+side][2]-=out['spine'][2]
    sh=J['RightArm'][f]-J['LeftArm'][f]; yaw=math.atan2(sh@fwd, sh@right)
    out['chest']=[0,yaw*0.8,0]; out['neck']=[0,-yaw*0.5,math.atan2(a,b)*0.4]
    return out

def finish(J, frames, fwd, ground):
    A=[angles(J,f,fwd) for f in frames]
    # Foot angles relative to how the foot sits when flat on the ground.
    for side,pre in (('R','Right'),('L','Left')):
        h=np.array([J[pre+'Foot'][f][1] for f in frames]); low=h<=np.percentile(h,35)
        rest=np.median([A[i]['_foot'+side] for i in range(len(A)) if low[i]])
        for a in A:
            w=max(-1.1,min(0.8,a['_foot'+side]-rest)); a['foot'+side]=[0,0,w-a['_shinW'+side]]
    lifts=[]
    for i,(f,a) in enumerate(zip(frames,A)):
        ext=max(0.42*math.cos(a['thigh'+s][2])+0.42*math.cos(a['thigh'+s][2]+a['shin'+s][2]) for s in 'RL')
        air=max(0.0,(min(J['RightFoot'][f][1],J['LeftFoot'][f][1])-ground)*SC-0.02)
        lifts.append(0.09+ext-0.93+min(air,0.12))
    for a,l in zip(A,lifts):
        a['lift']=l
        for k in [k for k in a if k.startswith('_')]: del a[k]
    return A

NAMES=['hips','spine','chest','neck','armL','foreL','armR','foreR','thighL','shinL','footL','thighR','shinR','footR']
def table(A,n):
    m=len(A); out=[]
    for i in range(n):
        x=i*(m)/n; i0=int(x)%m; i1=(i0+1)%m; w=x-int(x)
        row=[]
        for name in NAMES[1:]:
            v=[(1-w)*A[i0][name][k]+w*A[i1][name][k] for k in range(3)]
            row+= [round(q,3) for q in v]
        row.append(round((1-w)*A[i0]['lift']+w*A[i1]['lift'],3))
        out.append(row)
    return out

def gait(path, want=None):
    J,ft=fk(path); n=len(J['Hips'])
    ground=np.percentile(np.concatenate([J['RightFoot'][:,1],J['LeftFoot'][:,1]]),3)
    hips=J['Hips']
    def rel(pre):
        v=np.gradient(hips,axis=0); d=v/(np.linalg.norm(v[:,[0,2]],axis=1)[:,None]+1e-9); d[:,1]=0
        return np.einsum('ij,ij->i',J[pre+'Foot']-hips,d)
    r=rel('Right')
    k=int(0.1/ft)
    peaks=[i for i in range(k,n-k) if r[i]==r[i-k:i+k+1].max() and r[i]>1]   # right foot strike
    cyc=[(a,b) for a,b in zip(peaks,peaks[1:]) if 0.45<(b-a)*ft<1.7]
    a,b=cyc[len(cyc)//2]
    disp=hips[b]-hips[a]; disp[1]=0; fwd=disp/np.linalg.norm(disp)
    speed=np.linalg.norm(disp)*SC/((b-a)*ft)
    A=finish(J,range(a,b),fwd,ground)
    T=table(A,32)
    # Ground covered per cycle, from how fast the planted foot travels back on our skeleton.
    N=len(A); xs={s:[0.42*math.sin(x['thigh'+s][2])+0.42*math.sin(x['thigh'+s][2]+x['shin'+s][2]) for x in A] for s in 'RL'}
    rates=[]
    for s,pre in (('R','Right'),('L','Left')):
        for i in range(N):
            if J[pre+'Foot'][a+i][1]-ground < 1.6:
                d=(xs[s][(i+1)%N]-xs[s][i-1])/2*N
                if d<0: rates.append(-d)
    L=float(np.median(rates))
    print(path, 'cycle %.2fs speed %.2f m/s length %.2f (mocap %.2f) stance samples %d'%((b-a)*ft,speed,L,np.linalg.norm(disp)*SC,len(rates)))
    return {'speed':round(float(speed),2),'length':round(L,2),'frames':T}

def kick(path):
    J,ft=fk(path); n=len(J['Hips'])
    ground=np.percentile(np.concatenate([J['RightFoot'][:,1],J['LeftFoot'][:,1]]),3)
    v={p:np.linalg.norm(np.gradient(J[p+'Foot'],axis=0),axis=1) for p in ('Right','Left')}
    foot=max(v,key=lambda p:v[p].max()); c=int(v[foot].argmax())
    d=J['Hips'][c]-J['Hips'][max(0,c-int(0.25/ft))]; d[1]=0; fwd=d/np.linalg.norm(d)
    a,b=max(0,c-int(0.06/ft)),min(n,c+int(0.4/ft))
    A=finish(J,range(a,b),fwd,ground)
    print(path,'kick foot',foot,'frames',a,b,'of',n, 'thigh', [round(x['thighR'][2],2) for x in A[::8]])
    A=A+[A[-1]]
    return {'foot':foot[0],'frames':table(A[:-1],24)}

if __name__=='__main__':
    for f in sys.argv[1:]:
        gait(f)
