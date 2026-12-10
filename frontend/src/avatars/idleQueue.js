// Boşta çalışan iş kuyruğu: işler sırayla, schedule'ın verdiği anda (tarayıcı boşta) tek tek çalışır.
// add(job) işi sona ekler ve iptal işlevi döner. İptal edilen iş kuyruktan hemen çıkar: kendi boşta turunu
// harcamaz (hızlı renk gezintisinde ölü işler birikip canlı işi saniyelerce geciktiriyordu).
export function idleQueue(schedule) {
  const jobs = []
  let pumping = false
  const pump = () => {
    pumping = jobs.length > 0
    if (!pumping) return
    schedule(() => {
      jobs.shift()?.()
      pump()
    })
  }
  return {
    add(job) {
      jobs.push(job)
      if (!pumping) pump()
      return () => {
        const i = jobs.indexOf(job)
        if (i >= 0) jobs.splice(i, 1)
      }
    },
    get size() {
      return jobs.length
    },
  }
}
