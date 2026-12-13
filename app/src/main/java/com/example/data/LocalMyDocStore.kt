package com.example.data

import android.content.Context
import com.example.model.AppSession
import com.example.model.DoctorUser
import com.example.model.Patient
import com.example.model.PatientSeeingDetailItem
import com.example.model.PatientSeeingGroup
import com.example.model.PatientSeeingRecord
import org.json.JSONArray
import org.json.JSONObject

class LocalMyDocStore(context: Context) {
  private val prefs = context.getSharedPreferences("mydoc_local_store_v1", Context.MODE_PRIVATE)

  fun saveSession(session: AppSession) {
    val obj = JSONObject()
    obj.put("selectedBranchId", session.selectedBranchId)
    when (session) {
      is AppSession.PatientSession -> {
        obj.put("role", "patient")
        obj.put("id", session.patient.id)
        obj.put("fio", session.patient.fio)
        obj.put("phone", session.patient.phone)
        obj.put("iin", session.patient.iin)
        if (session.patient.branchId != null) {
          obj.put("branchId", session.patient.branchId)
        }
      }
      is AppSession.DoctorSession -> {
        obj.put("role", "doctor")
        obj.put("id", session.doctor.id)
        obj.put("fullname", session.doctor.fullname)
        obj.put("login", session.doctor.login ?: "")
        obj.put("position", session.doctor.position ?: "")
        obj.put("branchIds", JSONArray(session.doctor.branchIds))
      }
    }
    prefs.edit().putString("session", obj.toString()).apply()
  }

  fun loadSession(): AppSession? {
    val raw = prefs.getString("session", null) ?: return null
    return try {
      val obj = JSONObject(raw)
      val branchId = obj.optInt("selectedBranchId", 2)
      if (obj.optString("role") == "doctor") {
        val arr = obj.optJSONArray("branchIds")
        val branches = mutableListOf<Int>()
        if (arr != null) {
          for (i in 0 until arr.length()) branches.add(arr.optInt(i))
        }
        AppSession.DoctorSession(
          doctor =
            DoctorUser(
              id = obj.optInt("id"),
              fullname = obj.optString("fullname"),
              login = obj.optString("login").ifBlank { null },
              position = obj.optString("position").ifBlank { null },
              branchIds = branches.ifEmpty { listOf(2) },
            ),
          selectedBranchId = branchId,
        )
      } else {
        AppSession.PatientSession(
          patient =
            Patient(
              id = obj.optInt("id"),
              fio = obj.optString("fio"),
              phone = obj.optString("phone"),
              iin = obj.optString("iin"),
              branchId = if (obj.has("branchId")) obj.optInt("branchId") else null,
            ),
          selectedBranchId = branchId,
        )
      }
    } catch (_: Exception) {
      null
    }
  }

  fun clearSession() {
    prefs.edit().remove("session").apply()
  }

  fun getLocalProtocols(patientId: Int): List<PatientSeeingRecord> {
    val raw = prefs.getString("protocols_$patientId", null) ?: return emptyList()
    return try {
      val arr = JSONArray(raw)
      val list = mutableListOf<PatientSeeingRecord>()
      for (i in 0 until arr.length()) {
        val obj = arr.getJSONObject(i)
        val detailsArr = obj.optJSONArray("details") ?: JSONArray()
        val groups = mutableListOf<PatientSeeingGroup>()
        for (g in 0 until detailsArr.length()) {
          val gObj = detailsArr.getJSONObject(g)
          val dArr = gObj.optJSONArray("data") ?: JSONArray()
          val items = mutableListOf<PatientSeeingDetailItem>()
          for (d in 0 until dArr.length()) {
            val dObj = dArr.getJSONObject(d)
            items.add(
              PatientSeeingDetailItem(
                label = dObj.optString("label").ifBlank { null },
                value = dObj.optString("value"),
              )
            )
          }
          groups.add(PatientSeeingGroup(gObj.optString("groupName"), items))
        }
        list.add(
          PatientSeeingRecord(
            id = obj.optString("id"),
            patientId = obj.optInt("patientId"),
            branchId = if (obj.has("branchId")) obj.optInt("branchId") else null,
            doctorName = obj.optString("doctorName").ifBlank { null },
            serviceName = obj.optString("serviceName").ifBlank { null },
            createdAt = obj.optString("createdAt"),
            details = groups,
            isLocalStub = true,
          )
        )
      }
      list
    } catch (_: Exception) {
      emptyList()
    }
  }

  fun saveLocalProtocol(patientId: Int, record: PatientSeeingRecord): List<PatientSeeingRecord> {
    val existing = getLocalProtocols(patientId)
    val updated = listOf(record) + existing
    val arr = JSONArray()
    updated.forEach { rec ->
      val obj = JSONObject()
      obj.put("id", rec.id)
      obj.put("patientId", rec.patientId)
      if (rec.branchId != null) obj.put("branchId", rec.branchId)
      obj.put("doctorName", rec.doctorName ?: "")
      obj.put("serviceName", rec.serviceName ?: "")
      obj.put("createdAt", rec.createdAt)
      val detailsArr = JSONArray()
      rec.details.forEach { grp ->
        val gObj = JSONObject()
        gObj.put("groupName", grp.groupName)
        val dArr = JSONArray()
        grp.data.forEach { item ->
          val dObj = JSONObject()
          dObj.put("label", item.label ?: "")
          dObj.put("value", item.value)
          dArr.put(dObj)
        }
        gObj.put("data", dArr)
        detailsArr.put(gObj)
      }
      obj.put("details", detailsArr)
      arr.put(obj)
    }
    prefs.edit().putString("protocols_$patientId", arr.toString()).apply()
    return updated
  }
}
