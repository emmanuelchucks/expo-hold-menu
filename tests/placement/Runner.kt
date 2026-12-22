import com.emmanuelchucks.holdmenu.HoldMenuInsets
import com.emmanuelchucks.holdmenu.HoldMenuLayout
import com.emmanuelchucks.holdmenu.HoldMenuLayoutOptions
import com.emmanuelchucks.holdmenu.HoldMenuPoint
import com.emmanuelchucks.holdmenu.HoldMenuRect
import com.emmanuelchucks.holdmenu.HoldMenuSize
import com.emmanuelchucks.holdmenu.HoldMenuSlide
import com.emmanuelchucks.holdmenu.holdMenuSnap
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.Locale
import kotlin.math.abs

private fun fmt(v: Double, places: Int = 4): String {
  val clean = if (abs(v) < 1e-12) 0.0 else v
  return String.format(Locale.US, "%.${places}f", clean)
}

private fun fmtRect(r: HoldMenuRect?): String =
  if (r == null) "none" else "${fmt(r.x)} ${fmt(r.y)} ${fmt(r.width)} ${fmt(r.height)}"

private fun runPlacement(parts: List<String>): String {
  val nums = parts.drop(1).map { it.toDouble() }
  val window = HoldMenuSize(nums[0], nums[1])
  val safe = HoldMenuInsets(nums[2], nums[3], nums[4], nums[5])
  val copy = HoldMenuRect(nums[6], nums[7], nums[8], nums[9])
  val bar = if (nums[10] >= 0.0 && nums[11] >= 0.0) HoldMenuSize(nums[10], nums[11]) else null
  val actions = if (nums[12] >= 0.0 && nums[13] >= 0.0) HoldMenuSize(nums[12], nums[13]) else null
  val alignRight = nums[14] != 0.0
  val pixelScale = nums[15]
  val options = HoldMenuLayoutOptions(
    pixelScale = pixelScale,
    barGap = nums[16],
    lift = nums[17],
    maxLift = nums[18],
    overlap = nums[19] != 0.0,
  )

  val p = HoldMenuLayout.place(window, safe, copy, bar, actions, alignRight, options)
  return listOf(
    p.arrangement.name.lowercase(Locale.US),
    fmt(p.scale, 4),
    fmtRect(p.copy),
    fmtRect(p.bar),
    fmtRect(p.actions),
    fmtRect(p.viewport),
    fmtRect(p.clip),
  ).joinToString(" | ")
}

private fun runRow(parts: List<String>): String {
  val n = parts.drop(1).map { it.toDouble() }
  val row = HoldMenuLayout.row(n[0].toInt(), n[1], n[2], n[3], n[4], n[5])
  return "${row.count} ${fmt(row.pitch)} ${fmt(row.inset)}"
}

private fun runSnap(parts: List<String>): String {
  val value = parts[1].toDouble()
  val scale = parts[2].toDouble()
  return fmt(holdMenuSnap(value, scale), 6)
}

private fun runSlide(line: String): String {
  val sections = line.split("|").map { it.trim() }
  val head = sections[0].split(" ")
  val start = HoldMenuPoint(head[1].toDouble(), head[2].toDouble())
  val boxes = mutableListOf<Pair<String, HoldMenuRect>>()
  if (sections[1].isNotEmpty()) {
    for (raw in sections[1].split(";")) {
      val kv = raw.split("=", limit = 2)
      val coords = kv[1].split(",").map { it.toDouble() }
      boxes.add(kv[0] to HoldMenuRect(coords[0], coords[1], coords[2], coords[3]))
    }
  }
  val itemAt: (HoldMenuPoint) -> String? = { pt -> boxes.firstOrNull { it.second.contains(pt) }?.first }
  val slide = HoldMenuSlide(start)
  val out = mutableListOf<String>()
  for (step in sections[2].split(" ")) {
    if (step == "C") {
      val res = slide.cancel()
      out.add(if (res is HoldMenuSlide.Ending.StayOpen) "stayOpen" else "unexpected")
    } else {
      val kind = step.substring(0, 1)
      val coords = step.substring(2).split(",").map { it.toDouble() }
      val pt = HoldMenuPoint(coords[0], coords[1])
      if (kind == "M") {
        val changed = slide.move(pt, itemAt)
        out.add("${if (changed) "1" else "0"}:${slide.over ?: "none"}")
      } else if (kind == "E") {
        when (val res = slide.end(pt, itemAt)) {
          is HoldMenuSlide.Ending.Pick -> out.add("pick:${res.id}")
          is HoldMenuSlide.Ending.StayOpen -> out.add("stayOpen")
        }
      }
    }
  }
  return out.joinToString(" ")
}

fun main() {
  val reader = BufferedReader(InputStreamReader(System.`in`))
  val sb = StringBuilder()
  while (true) {
    val line = reader.readLine() ?: break
    if (line.isEmpty()) continue
    val parts = line.split(" ")
    val ans = when (parts.firstOrNull()) {
      "P" -> runPlacement(parts)
      "N" -> runSnap(parts)
      "R" -> runRow(parts)
      "S" -> runSlide(line)
      else -> "unknown"
    }
    sb.append(ans).append('\n')
  }
  print(sb.toString())
}
