import AppKit
import Speech
import AVFoundation

let args=CommandLine.arguments
let app=NSApplication.shared
app.setActivationPolicy(.accessory)
let recognizer=SFSpeechRecognizer(locale:Locale(identifier:"zh-CN"))
if args.contains("--check") {
 print(recognizer?.supportsOnDeviceRecognition == true ? "on-device-supported" : "on-device-unavailable")
 exit(0)
}
guard args.count==2 else { exit(2) }
let folder=URL(fileURLWithPath:args[1])
var engine:AVAudioEngine?
var request:SFSpeechAudioBufferRecognitionRequest?
var task:SFSpeechRecognitionTask?
var timer:Timer?
// Speech may replace its partial result when a new utterance begins after silence.
struct SessionTranscript {
 var completed:[String]=[]
 var partial=""
 var firstTime:TimeInterval?
 var lastEnd:TimeInterval=0
 var lastUpdate=Date.distantPast
 // Ignore punctuation and minor recognition corrections when Apple revises the same audio.
 private func isRevision(_ text:String,_ previous:String)->Bool{
  let a=Array(text.filter{$0.isLetter || $0.isNumber})
  let b=Array(previous.filter{$0.isLetter || $0.isNumber})
  if a==b{return true}
  guard min(a.count,b.count)>=4,abs(a.count-b.count)<=1 else{return false}
  let prefix=zip(a,b).prefix{$0.0==$0.1}.count
  let suffix=zip(a.dropFirst(prefix).reversed(),b.dropFirst(prefix).reversed()).prefix{$0.0==$0.1}.count
  return max(a.count,b.count)-prefix-suffix<=1
 }
 mutating func accept(_ text:String,first:TimeInterval,last:TimeInterval,now:Date=Date(),stopping:Bool=false){
  guard !text.isEmpty else{return}
  let longPause=now.timeIntervalSince(lastUpdate)>2
  if let previous=firstTime{
   let newAudio=first>previous+0.3 && first>=lastEnd-0.2 && last>lastEnd+0.15
   let newWords = !text.hasPrefix(partial) && !partial.hasPrefix(text) && partial.prefix(2) != text.prefix(2)
   let revision=isRevision(text,partial)
   // Final results can revise timestamps as well as wording. A timing jump by itself
   // cannot start a second copy of the same phrase during finalization.
   let separateUtterance=revision ? newAudio && longPause && !stopping : newAudio || (longPause && newWords)
   if separateUtterance{commit()}
  }
  partial=text;firstTime=first;lastEnd=last;lastUpdate=now
 }
 mutating func commit(){if !partial.isEmpty{completed.append(partial)};partial="";firstTime=nil;lastEnd=0}
 var text:String{(completed+[partial]).filter{!$0.isEmpty}.joined(separator:"\n")}
}
if args.contains("--test-transcript") {
 var t=SessionTranscript();t.accept("第一",first:0,last:1);t.accept("第一段完整内容",first:0,last:2)
 t.accept("第二段",first:5,last:6);t.accept("第二段完整内容",first:5,last:7)
 t.commit();t.accept("第三段",first:0,last:1)
 assert(t.text == "第一段完整内容\n第二段完整内容\n第三段")
 var correction=SessionTranscript()
 let now=Date()
 correction.accept("请把这个文字放进输入框",first:0,last:2,now:now)
 correction.accept("把这个文字放进输入框。",first:0.4,last:2,now:now.addingTimeInterval(3))
 assert(correction.text == "把这个文字放进输入框。")
 correction.accept("把这个文字放进输入框。",first:5,last:7,now:now.addingTimeInterval(6))
 assert(correction.text == "把这个文字放进输入框。\n把这个文字放进输入框。")
 correction.commit()
 correction.accept("把这个文字放进输入框。",first:0,last:2)
 assert(correction.text == Array(repeating:"把这个文字放进输入框。",count:3).joined(separator:"\n"))
 var replay=SessionTranscript()
 replay.accept("这是一次语音输入测试",first:0,last:1.3,now:now)
 replay.accept("这是一次语音输入测试",first:1.2,last:2.9,now:now.addingTimeInterval(0.3))
 replay.accept("这是一次语音输入测试",first:3,last:4.7,now:now.addingTimeInterval(4),stopping:true)
 assert(replay.text == "这是一次语音输入测试")
 var finalNewWords=SessionTranscript()
 finalNewWords.accept("先写标题",first:0,last:1.3,now:now)
 finalNewWords.accept("接着补充具体例子",first:3,last:4.7,now:now.addingTimeInterval(4),stopping:true)
 assert(finalNewWords.text == "先写标题\n接着补充具体例子")
 print("transcript-tests-passed");exit(0)
}
var sessionTranscript=SessionTranscript()
var transcript:String{sessionTranscript.text}
var level:Float=0
var taskVersion=0
var ended=false
var stopping=false
var started=Date()
func status(_ state:String,_ message:String="") {
 let data:[String:Any] = ["status":state,"text":transcript,"message":message,"seconds":Int(Date().timeIntervalSince(started)),"level":level]
 if let bytes=try? JSONSerialization.data(withJSONObject:data){try? bytes.write(to:folder.appendingPathComponent("status.json"),options:.atomic)}
}
func cleanup(){
 if let e=engine,e.isRunning{e.stop();e.inputNode.removeTap(onBus:0)}
 request?.endAudio()
}
func finish(_ state:String,_ message:String=""){
 if ended{return};ended=true;timer?.invalidate();cleanup();task?.cancel();status(state,message);app.terminate(nil)
}
func stop(){
 if stopping || ended{return};stopping=true;cleanup();status("transcribing","正在整理文字…")
 DispatchQueue.main.asyncAfter(deadline:.now()+6){if !ended{finish("completed")}}
}
func listen(){
 if ended{return};if FileManager.default.fileExists(atPath:folder.appendingPathComponent("cancel").path){finish("cancelled");return};timer?.invalidate()
 guard let r=recognizer,r.isAvailable else {finish("failed","系统语音识别暂不可用，请稍后重试");return}
 guard r.supportsOnDeviceRecognition else {finish("failed","本机暂未提供中文离线识别。请在系统设置中启用并下载中文听写语言后重试。");return}
 let e=AVAudioEngine();engine=e
 func recognize(){
  if ended || stopping{return}
  taskVersion+=1;let version=taskVersion
  let next=SFSpeechAudioBufferRecognitionRequest();next.requiresOnDeviceRecognition=true;next.shouldReportPartialResults=true;next.taskHint = .dictation;request=next
  task=r.recognitionTask(with:next){result,error in DispatchQueue.main.async{
   if ended || version != taskVersion{return}
   if let result=result{
    let segments=result.bestTranscription.segments
    sessionTranscript.accept(result.bestTranscription.formattedString,first:segments.first?.timestamp ?? 0,last:(segments.last.map{$0.timestamp+$0.duration}) ?? 0,stopping:stopping)
    status(stopping ? "transcribing":"listening")
    if result.isFinal{if stopping{finish("completed")}else{sessionTranscript.commit();recognize()};return}
   }
   if let error=error{
    if stopping{finish("completed")}
    else if (error as NSError).code == 1110{sessionTranscript.commit();recognize()}
    else{finish("failed",error.localizedDescription)}
   }
  }}
 }
 recognize()
 let input=e.inputNode,format=input.outputFormat(forBus:0)
 guard format.sampleRate>0 && format.channelCount>0 else{finish("failed","没有可用的麦克风，请检查系统声音输入设置");return}
 input.installTap(onBus:0,bufferSize:1024,format:format){buffer,_ in
  request?.append(buffer)
  if let samples=buffer.floatChannelData?[0]{let count=Int(buffer.frameLength);var sum:Float=0;for i in 0..<count{sum+=samples[i]*samples[i]};let volume=min(1,sqrt(sum/Float(max(1,count)))*12);DispatchQueue.main.async{level=volume}}
 }
 do{e.prepare();try e.start();started=Date();status("listening","正在聆听…")}catch{finish("failed",error.localizedDescription);return}
 timer=Timer.scheduledTimer(withTimeInterval:0.2,repeats:true){_ in
  if FileManager.default.fileExists(atPath:folder.appendingPathComponent("cancel").path){finish("cancelled");return}
  if FileManager.default.fileExists(atPath:folder.appendingPathComponent("stop").path)||Date().timeIntervalSince(started)>55{stop()}else if !stopping{status("listening","正在聆听…")}
 }
}
status("authorizing","请允许系统使用麦克风和语音识别")
timer=Timer.scheduledTimer(withTimeInterval:0.2,repeats:true){_ in if FileManager.default.fileExists(atPath:folder.appendingPathComponent("cancel").path){finish("cancelled")}else if FileManager.default.fileExists(atPath:folder.appendingPathComponent("stop").path){finish("completed")}}
SFSpeechRecognizer.requestAuthorization{authorization in DispatchQueue.main.async{
 if ended{return}
 guard authorization == .authorized else{finish("failed","请在系统设置 → 隐私与安全性 → 语音识别中允许“Muty Design语音输入”");return}
 AVCaptureDevice.requestAccess(for:.audio){allowed in DispatchQueue.main.async{
  if ended{return}
  if allowed{listen()}else{finish("failed","请在系统设置 → 隐私与安全性 → 麦克风中允许“Muty Design语音输入”")}
 }}
}}
DispatchQueue.main.asyncAfter(deadline:.now()+90){if !ended{finish("failed","语音输入已超时，请重新点击麦克风")}}
app.run()
