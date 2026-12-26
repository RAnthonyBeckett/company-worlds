/** Keep the last visible wallet through server refreshes until that spin lands. */
export class ReelBalance {
  pending: {n:number,credits:number}|null=null;
  update(previous:any,next:any,oldFrame:any,newFrame:any) {
    const reel=(screen:any)=>screen?.panels.find((p:any)=>p.k==='slots');
    const a=reel(previous),b=reel(next);
    if(!b || oldFrame?.name!==newFrame.name) this.pending=null;
    else if(a && b.n>a.n) this.pending={n:b.n,credits:oldFrame.credits};
  }
  show(balance:number) { return this.pending?.credits??balance; }
  land(n:number) {
    if(this.pending?.n!==n) return false;
    this.pending=null;
    return true;
  }
}
