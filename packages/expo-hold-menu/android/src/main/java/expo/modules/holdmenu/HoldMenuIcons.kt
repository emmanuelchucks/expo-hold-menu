package expo.modules.holdmenu

import android.content.Context
import android.graphics.Typeface
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.toBitmap
import com.facebook.react.common.assets.ReactFontManager

/**
 * Lightweight standalone icon renderer for Android (zero material-icons-extended bloat):
 * supports ~15 inline ImageVectors, Android res/drawable names, and font ligatures via
 * React Native's public ReactFontManager (zero-config with expo-symbols / expo-font).
 */
@Composable
internal fun HoldMenuActionIcon(
  context: Context,
  kind: String?,
  name: String?,
  fontFamilyName: String?,
  defaultIconFont: String,
  tint: Color,
  rtl: Boolean,
  mirrorInRTL: Boolean,
) {
  if (name.isNullOrEmpty()) return
  val shouldMirror = rtl && (mirrorInRTL || name == "reply" || name == "forward")
  val modifier = Modifier
    .size(22.dp)
    .graphicsLayer { if (shouldMirror) scaleX = -1f }
    .clearAndSetSemantics {}

  when (kind) {
    "symbol" -> {
      val familyName = fontFamilyName?.takeIf { it.isNotEmpty() } ?: defaultIconFont
      if (familyName.isEmpty()) return
      val localDensity = LocalDensity.current
      val family = remember(familyName) {
        val tf = ReactFontManager.getInstance().getTypeface(familyName, Typeface.NORMAL, context.assets)
        tf?.let { FontFamily(it) }
      } ?: return
      Text(
        text = name,
        color = tint,
        fontFamily = family,
        fontSize = with(localDensity) { 22.dp.toSp() },
        modifier = Modifier
          .graphicsLayer { if (shouldMirror) scaleX = -1f }
          .clearAndSetSemantics {},
      )
    }

    "drawable" -> {
      val bitmap = remember(name) {
        val resId = context.resources.getIdentifier(name, "drawable", context.packageName)
        if (resId == 0) {
          null
        } else {
          ContextCompat.getDrawable(context, resId)?.toBitmap()?.asImageBitmap()
        }
      } ?: return
      Image(
        bitmap = bitmap,
        contentDescription = null,
        colorFilter = ColorFilter.tint(tint),
        modifier = modifier,
      )
    }

    else -> {
      val vector = remember(name) { builtInVector(name) } ?: return
      Icon(imageVector = vector, contentDescription = null, tint = tint, modifier = modifier)
    }
  }
}

private fun strokeVector(name: String, block: ImageVector.Builder.() -> Unit): ImageVector =
  ImageVector.Builder(
    name = name,
    defaultWidth = 24.dp,
    defaultHeight = 24.dp,
    viewportWidth = 24f,
    viewportHeight = 24f,
  ).apply(block).build()

private fun ImageVector.Builder.strokePath(block: androidx.compose.ui.graphics.vector.PathBuilder.() -> Unit) {
  path(
    stroke = SolidColor(Color.Black),
    strokeLineWidth = 1.9f,
    strokeLineCap = StrokeCap.Round,
    strokeLineJoin = StrokeJoin.Round,
    pathBuilder = block,
  )
}

internal fun builtInVector(name: String): ImageVector? = when (name) {
  "reply" -> strokeVector("reply") {
    strokePath {
      moveTo(9f, 14f); lineTo(4f, 9f); lineTo(9f, 4f)
      moveTo(20f, 20f); verticalLineTo(13f); curveTo(20f, 10.8f, 18.2f, 9f, 16f, 9f); lineTo(4f, 9f)
    }
  }
  "forward" -> strokeVector("forward") {
    strokePath {
      moveTo(15f, 14f); lineTo(20f, 9f); lineTo(15f, 4f)
      moveTo(4f, 20f); verticalLineTo(13f); curveTo(4f, 10.8f, 5.8f, 9f, 8f, 9f); lineTo(20f, 9f)
    }
  }
  "copy" -> strokeVector("copy") {
    strokePath {
      moveTo(9f, 9f); horizontalLineTo(19f); verticalLineTo(21f); horizontalLineTo(9f); close()
      moveTo(5f, 15f); horizontalLineTo(4f); verticalLineTo(3f); horizontalLineTo(14f); verticalLineTo(5f)
    }
  }
  "edit" -> strokeVector("edit") {
    strokePath {
      moveTo(16.5f, 3.5f); lineTo(20.5f, 7.5f); lineTo(8f, 20f); lineTo(4f, 20f); lineTo(4f, 16f); close()
    }
  }
  "delete" -> strokeVector("delete") {
    strokePath {
      moveTo(3f, 6f); horizontalLineTo(21f)
      moveTo(8f, 6f); verticalLineTo(4f); horizontalLineTo(16f); verticalLineTo(6f)
      moveTo(6f, 6f); lineTo(7f, 20f); horizontalLineTo(17f); lineTo(18f, 6f)
      moveTo(10f, 11f); verticalLineTo(16f); moveTo(14f, 11f); verticalLineTo(16f)
    }
  }
  "pin" -> strokeVector("pin") {
    strokePath {
      moveTo(12f, 17f); verticalLineTo(22f)
      moveTo(6f, 17f); horizontalLineTo(18f); lineTo(16f, 12f); verticalLineTo(5f); horizontalLineTo(17f)
      moveTo(7f, 5f); horizontalLineTo(17f)
      moveTo(8f, 5f); verticalLineTo(12f); lineTo(6f, 17f)
    }
  }
  "unpin" -> strokeVector("unpin") {
    strokePath {
      moveTo(3f, 3f); lineTo(21f, 21f)
      moveTo(12f, 17f); verticalLineTo(22f)
      moveTo(6f, 17f); horizontalLineTo(16f)
      moveTo(9f, 5f); horizontalLineTo(17f)
    }
  }
  "share" -> strokeVector("share") {
    strokePath {
      moveTo(12f, 3f); verticalLineTo(15f)
      moveTo(7f, 8f); lineTo(12f, 3f); lineTo(17f, 8f)
      moveTo(5f, 14f); verticalLineTo(20f); horizontalLineTo(19f); verticalLineTo(14f)
    }
  }
  "info" -> strokeVector("info") {
    strokePath {
      moveTo(12f, 21f); curveTo(7.03f, 21f, 3f, 16.97f, 3f, 12f)
      curveTo(3f, 7.03f, 7.03f, 3f, 12f, 3f)
      curveTo(16.97f, 3f, 21f, 7.03f, 21f, 12f)
      curveTo(21f, 16.97f, 16.97f, 21f, 12f, 21f)
      moveTo(12f, 11f); verticalLineTo(16f)
      moveTo(12f, 8f); verticalLineTo(8.1f)
    }
  }
  "report" -> strokeVector("report") {
    strokePath {
      moveTo(5f, 21f); verticalLineTo(4f); lineTo(19f, 4f); lineTo(16f, 9f); lineTo(19f, 14f); lineTo(5f, 14f)
    }
  }
  "save" -> strokeVector("save") {
    strokePath {
      moveTo(12f, 3f); verticalLineTo(15f)
      moveTo(7f, 10f); lineTo(12f, 15f); lineTo(17f, 10f)
      moveTo(4f, 19f); horizontalLineTo(20f)
    }
  }
  "select" -> strokeVector("select") {
    strokePath {
      moveTo(9f, 12f); lineTo(11f, 14f); lineTo(15f, 10f)
      moveTo(12f, 21f); curveTo(7.03f, 21f, 3f, 16.97f, 3f, 12f)
      curveTo(3f, 7.03f, 7.03f, 3f, 12f, 3f)
      curveTo(16.97f, 3f, 21f, 7.03f, 21f, 12f)
      curveTo(21f, 16.97f, 16.97f, 21f, 12f, 21f)
    }
  }
  "more" -> strokeVector("more") {
    strokePath {
      moveTo(5f, 12f); horizontalLineTo(5.1f)
      moveTo(12f, 12f); horizontalLineTo(12.1f)
      moveTo(19f, 12f); horizontalLineTo(19.1f)
    }
  }
  "add" -> strokeVector("add") {
    strokePath {
      moveTo(12f, 5f); verticalLineTo(19f)
      moveTo(5f, 12f); horizontalLineTo(19f)
    }
  }
  "check" -> strokeVector("check") {
    strokePath {
      moveTo(5f, 13f); lineTo(9.5f, 17.5f); lineTo(19f, 7.5f)
    }
  }
  else -> null
}
