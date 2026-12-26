package vn.ticketbus.keystore

import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class TbKeystoreModule : Module() {
  private val keystoreProvider = "AndroidKeyStore"
  private val sigAlgorithm = "SHA256withECDSA"

  private fun loadKeyStore(): KeyStore {
    return KeyStore.getInstance(keystoreProvider).apply { load(null) }
  }

  private fun describeSecurityLevel(key: PrivateKey): Pair<Boolean, String> {
    val factory = KeyFactory.getInstance(key.algorithm, keystoreProvider)
    val info = factory.getKeySpec(key, KeyInfo::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val level = when (info.securityLevel) {
        KeyProperties.SECURITY_LEVEL_STRONGBOX -> "STRONGBOX"
        KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "TRUSTED_ENVIRONMENT"
        KeyProperties.SECURITY_LEVEL_SOFTWARE -> "SOFTWARE"
        else -> "UNKNOWN(${info.securityLevel})"
      }
      val hw = info.securityLevel == KeyProperties.SECURITY_LEVEL_STRONGBOX ||
        info.securityLevel == KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT
      return hw to level
    }
    @Suppress("DEPRECATION")
    val hw = info.isInsideSecureHardware
    return hw to (if (hw) "SECURE_HARDWARE" else "SOFTWARE")
  }

  private fun toPem(der: ByteArray): String {
    val b64 = Base64.encodeToString(der, Base64.NO_WRAP)
    val lines = b64.chunked(64).joinToString("\n")
    return "-----BEGIN PUBLIC KEY-----\n$lines\n-----END PUBLIC KEY-----"
  }

  private fun keyInfoMap(alias: String, ks: KeyStore): Map<String, Any>? {
    if (!ks.containsAlias(alias)) return null
    val cert = ks.getCertificate(alias) ?: return null
    val priv = ks.getKey(alias, null) as? PrivateKey ?: return null
    val (inHw, level) = describeSecurityLevel(priv)
    return mapOf(
      "alias" to alias,
      "publicKeyPem" to toPem(cert.publicKey.encoded),
      "algorithm" to "ECDSA P-256 (secp256r1) / $sigAlgorithm",
      "isInsideSecureHardware" to inHw,
      "securityLevel" to level,
    )
  }

  override fun definition() = ModuleDefinition {
    Name("TbKeystore")

    AsyncFunction("generateKeyPair") { alias: String ->
      val ks = loadKeyStore()
      if (ks.containsAlias(alias)) {
        ks.deleteEntry(alias)
      }
      val kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, keystoreProvider)
      val spec = KeyGenParameterSpec.Builder(
        alias,
        KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY,
      )
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .build()
      kpg.initialize(spec)
      kpg.generateKeyPair()
      val refreshed = loadKeyStore()
      keyInfoMap(alias, refreshed)
        ?: throw IllegalStateException("Không đọc được khóa vừa sinh cho alias=$alias")
    }

    AsyncFunction("getKeyInfo") { alias: String ->
      keyInfoMap(alias, loadKeyStore())
    }

    AsyncFunction("sign") { alias: String, payload: String ->
      val ks = loadKeyStore()
      val priv = ks.getKey(alias, null) as? PrivateKey
        ?: throw IllegalStateException("Không tìm thấy khóa riêng cho alias=$alias")
      val sig = Signature.getInstance(sigAlgorithm).apply {
        initSign(priv)
        update(payload.toByteArray(Charsets.UTF_8))
      }
      val signatureBytes = sig.sign()
      mapOf(
        "signatureBase64" to Base64.encodeToString(signatureBytes, Base64.NO_WRAP),
        "algorithm" to sigAlgorithm,
      )
    }

    AsyncFunction("verify") { alias: String, payload: String, signatureBase64: String ->
      val ks = loadKeyStore()
      val pub = ks.getCertificate(alias)?.publicKey
        ?: throw IllegalStateException("Không tìm thấy khóa công khai cho alias=$alias")
      val sigBytes = Base64.decode(signatureBase64, Base64.NO_WRAP)
      val sig = Signature.getInstance(sigAlgorithm).apply {
        initVerify(pub)
        update(payload.toByteArray(Charsets.UTF_8))
      }
      sig.verify(sigBytes)
    }

    AsyncFunction("deleteKey") { alias: String ->
      val ks = loadKeyStore()
      if (ks.containsAlias(alias)) {
        ks.deleteEntry(alias)
        true
      } else {
        false
      }
    }

    AsyncFunction("setScreenSecure") { enabled: Boolean ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      activity.runOnUiThread {
        if (enabled) {
          activity.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
      true
    }
  }
}
