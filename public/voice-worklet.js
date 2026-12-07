/* DuoSync fallback: 16kHz mono PCM, continuous linear interpolation.
 * Silence is gated upstream by the Web Audio mic gate. Empty packets are not sent,
 * avoiding the background hiss and unnecessary bandwidth while nobody speaks.
 */
class DuoSyncPCMWorklet extends AudioWorkletProcessor {
  constructor(){
    super();
    this.step=sampleRate/16000;
    this.position=0;
    this.nextSample=0;
    this.previous=0;
    this.packet=new Int16Array(1600); // 100 ms at 16kHz
    this.length=0;
    this.peak=0;
  }
  accept(value){
    const scaled=Math.max(-1,Math.min(1,value));
    this.peak=Math.max(this.peak,Math.abs(scaled));
    this.packet[this.length++]=Math.round(scaled*(scaled<0?32768:32767));
    if(this.length===this.packet.length){
      // The microphone gain has faded down; do not send packets of background silence.
      if(this.peak>=.0018){
        const payload=this.packet;
        this.port.postMessage(payload.buffer,[payload.buffer]);
      }
      this.packet=new Int16Array(1600);
      this.peak=0;
      this.length=0;
    }
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(!channel)return true;
    for(let i=0;i<channel.length;i++){
      const position=this.position++;
      const current=channel[i];
      while(this.nextSample<=position){
        const frac=Math.max(0,Math.min(1,this.nextSample-(position-1)));
        this.accept(this.previous+(current-this.previous)*frac);
        this.nextSample+=this.step;
      }
      this.previous=current;
    }
    return true;
  }
}
registerProcessor('duosync-pcm',DuoSyncPCMWorklet);
