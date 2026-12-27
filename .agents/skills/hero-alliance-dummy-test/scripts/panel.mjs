import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Keep only the statistics panel. A different layout requires visual confirmation.
export function savePanel(dir,ui,render) {
  const clock=ui.nodes.find(n=>n.name==='timeValueTxt')
  const reset=ui.nodes.find(n=>n.name==='ResetBtn')
  if(!render?.dataURL?.startsWith('data:image/jpeg;base64,') ||
      ui.width!==2561 || ui.height!==1920 || Math.abs(clock?.x-32)>6 ||
      !clock || !reset || Math.abs(clock.y-1163)>6 || Math.abs(reset.y-1393)>6) return false
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dummy-crop-'))
  try {
    const jpg=path.join(tmp,'screen.jpg')
    fs.writeFileSync(jpg,Buffer.from(render.dataURL.split(',')[1],'base64'),{mode:0o600})
    const size=execFileSync('/usr/bin/sips',['-g','pixelWidth','-g','pixelHeight',jpg],{encoding:'utf8'})
    if(!size.includes('pixelWidth: 2561') || !size.includes('pixelHeight: 1920')) return false
    execFileSync('/usr/bin/sips',['-c','433','402','--cropOffset','1107','0','-s','format','png',jpg,'--out',path.join(dir,'panel.png')])
    return true
  } finally {fs.rmSync(tmp,{recursive:true,force:true})}
}
