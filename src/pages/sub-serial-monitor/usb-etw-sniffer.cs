using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace MyToolUsbEtwSniffer
{
    internal static class NativeEtw
    {
        public const uint WNODE_FLAG_TRACED_GUID = 0x00020000;
        public const uint EVENT_TRACE_REAL_TIME_MODE = 0x00000100;
        public const uint EVENT_TRACE_CONTROL_STOP = 1;
        public const uint EVENT_CONTROL_CODE_ENABLE_PROVIDER = 1;
        public const uint EVENT_CONTROL_CODE_CAPTURE_STATE = 2;
        public const uint PROCESS_TRACE_MODE_REAL_TIME = 0x00000100;
        public const uint PROCESS_TRACE_MODE_EVENT_RECORD = 0x10000000;
        public const byte TRACE_LEVEL_INFORMATION = 4;
        public static readonly ulong INVALID_PROCESSTRACE_HANDLE = ulong.MaxValue;

        public static readonly Guid PROVIDER_USB_UCX = new Guid("36da592d-e43a-4e28-af6f-4bc57c5a11e8");
        public static readonly Guid PROVIDER_USB_HUB3 = new Guid("ac52ad17-cc01-4f85-8df5-4dce4333c99b");

        [StructLayout(LayoutKind.Sequential)]
        public struct WNODE_HEADER
        {
            public uint BufferSize;
            public uint ProviderId;
            public ulong HistoricalContext;
            public long TimeStamp;
            public Guid Guid;
            public uint ClientContext;
            public uint Flags;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct EVENT_TRACE_PROPERTIES
        {
            public WNODE_HEADER Wnode;
            public uint BufferSize;
            public uint MinimumBuffers;
            public uint MaximumBuffers;
            public uint MaximumFileSize;
            public uint LogFileMode;
            public uint FlushTimer;
            public uint EnableFlags;
            public int AgeLimit;
            public uint NumberOfBuffers;
            public uint FreeBuffers;
            public uint EventsLost;
            public uint BuffersWritten;
            public uint LogBuffersLost;
            public uint RealTimeBuffersLost;
            public IntPtr LoggerThreadId;
            public uint LogFileNameOffset;
            public uint LoggerNameOffset;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct EVENT_DESCRIPTOR
        {
            public ushort Id;
            public byte Version;
            public byte Channel;
            public byte Level;
            public byte Opcode;
            public ushort Task;
            public ulong Keyword;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct EVENT_HEADER
        {
            public ushort Size;
            public ushort HeaderType;
            public ushort Flags;
            public ushort EventProperty;
            public uint ThreadId;
            public uint ProcessId;
            public long TimeStamp;
            public Guid ProviderId;
            public EVENT_DESCRIPTOR EventDescriptor;
            public ulong ProcessorTime;
            public Guid ActivityId;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct ETW_BUFFER_CONTEXT
        {
            public byte ProcessorNumber;
            public byte Alignment;
            public ushort LoggerId;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct EVENT_RECORD
        {
            public EVENT_HEADER EventHeader;
            public ETW_BUFFER_CONTEXT BufferContext;
            public ushort ExtendedDataCount;
            public ushort UserDataLength;
            public IntPtr ExtendedData;
            public IntPtr UserData;
            public IntPtr UserContext;
        }

        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        public delegate void EventRecordCallback(IntPtr eventRecord);

        // x64 EVENT_TRACE_LOGFILEW exact layout (448 bytes)
        [StructLayout(LayoutKind.Explicit, Size = 448)]
        public struct EVENT_TRACE_LOGFILEW
        {
            [FieldOffset(0)]
            public IntPtr LogFileName;
            [FieldOffset(8)]
            public IntPtr LoggerName;
            [FieldOffset(28)]
            public uint ProcessTraceMode;
            [FieldOffset(424)]
            public EventRecordCallback EventRecordCallback;
            [FieldOffset(440)]
            public IntPtr Context;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct PROPERTY_DATA_DESCRIPTOR
        {
            public ulong PropertyName;
            public uint ArrayIndex;
            public uint Reserved;
        }

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
        public static extern uint StartTraceW(
            out ulong TraceHandle,
            string InstanceName,
            IntPtr Properties);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
        public static extern uint ControlTraceW(
            ulong TraceHandle,
            string InstanceName,
            IntPtr Properties,
            uint ControlCode);

        [DllImport("advapi32.dll")]
        public static extern uint EnableTraceEx2(
            ulong TraceHandle,
            ref Guid ProviderId,
            uint ControlCode,
            byte Level,
            ulong MatchAnyKeyword,
            ulong MatchAllKeyword,
            uint Timeout,
            IntPtr EnableParameters);

        [DllImport("advapi32.dll", CharSet = CharSet.Unicode)]
        public static extern ulong OpenTraceW(ref EVENT_TRACE_LOGFILEW Logfile);

        [DllImport("advapi32.dll")]
        public static extern uint ProcessTrace(
            ulong[] HandleArray,
            uint HandleCount,
            IntPtr StartTime,
            IntPtr EndTime);

        [DllImport("advapi32.dll")]
        public static extern uint CloseTrace(ulong TraceHandle);

        [DllImport("tdh.dll")]
        public static extern uint TdhGetEventInformation(
            IntPtr Event,
            uint TdhContextCount,
            IntPtr TdhContext,
            IntPtr Buffer,
            ref uint BufferSize);

        [DllImport("tdh.dll")]
        public static extern uint TdhGetPropertySize(
            IntPtr pEvent,
            uint TdhContextCount,
            IntPtr pTdhContext,
            uint PropertyDataCount,
            PROPERTY_DATA_DESCRIPTOR[] pPropertyData,
            out uint pPropertySize);

        [DllImport("tdh.dll")]
        public static extern uint TdhGetProperty(
            IntPtr pEvent,
            uint TdhContextCount,
            IntPtr pTdhContext,
            uint PropertyDataCount,
            PROPERTY_DATA_DESCRIPTOR[] pPropertyData,
            uint BufferSize,
            byte[] pBuffer);
    }

    internal sealed class EndpointInfo
    {
        public ulong PipeHandle;
        public ulong UsbDevice;
        public byte EndpointAddress;
        public byte Attributes;
        public ushort MaxPacketSize;
        public bool IsBulk { get { return (Attributes & 0x03) == 0x02; } }
        public bool IsIn { get { return (EndpointAddress & 0x80) != 0; } }
    }

    internal sealed class UsbDeviceInfo
    {
        public ulong UsbDevice;
        public ushort Vid;
        public ushort Pid;
        public string Description;
        public string InterfacePath;
        public string PdoName;
        public HashSet<byte> AllowedEndpoints; // null means all Bulk endpoints on this device
    }

    internal static class Program
    {
        private const string SESSION_NAME = "MyToolUsbSerialMon";
        private static readonly object WriteLock = new object();
        private static StreamWriter _pipeWriter;
        private static NamedPipeClientStream _pipeClient;

        private static string _targetUsbInstance = "";
        private static string _targetPdoName = "";
        private static ushort _targetVid = 0;
        private static ushort _targetPid = 0;
        private static int _targetInterface = -1;

        private static ulong _sessionHandle = 0;
        private static ulong _traceHandle = NativeEtw.INVALID_PROCESSTRACE_HANDLE;
        private static volatile bool _stopping = false;

        private static readonly Dictionary<ulong, UsbDeviceInfo> _devices = new Dictionary<ulong, UsbDeviceInfo>();
        private static readonly Dictionary<ulong, EndpointInfo> _endpoints = new Dictionary<ulong, EndpointInfo>();
        private static readonly HashSet<ulong> _matchedDevices = new HashSet<ulong>();
        private static readonly HashSet<ulong> _fallbackCandidates = new HashSet<ulong>();
        private static bool _exactMatched = false;

        // Keep delegate alive for the lifetime of ProcessTrace
        private static NativeEtw.EventRecordCallback _callbackDelegate;

        private static int Main(string[] args)
        {
            string pipeName = "";
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                if (a == "--pipe" && i + 1 < args.Length) pipeName = args[++i];
                else if (a == "--instance" && i + 1 < args.Length) _targetUsbInstance = NormalizeInstance(args[++i]);
                else if (a == "--pdo" && i + 1 < args.Length) _targetPdoName = (args[++i] ?? "").Trim().ToUpperInvariant();
                else if (a == "--vid" && i + 1 < args.Length) ushort.TryParse(args[++i], System.Globalization.NumberStyles.HexNumber, null, out _targetVid);
                else if (a == "--pid" && i + 1 < args.Length) ushort.TryParse(args[++i], System.Globalization.NumberStyles.HexNumber, null, out _targetPid);
                else if (a == "--iface" && i + 1 < args.Length) int.TryParse(args[++i], out _targetInterface);
            }

            if (string.IsNullOrEmpty(pipeName))
            {
                return 2;
            }

            try
            {
                _pipeClient = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                _pipeClient.Connect(10000);
                _pipeWriter = new StreamWriter(_pipeClient, new UTF8Encoding(false)) { AutoFlush = true };
            }
            catch
            {
                return 3;
            }

            // Watch pipe EOF or STOP command from Electron parent
            Thread watchThread = new Thread(WatchParentPipe) { IsBackground = true };
            watchThread.Start();

            Console.CancelKeyPress += (s, e) => { e.Cancel = true; StopSession(); };
            AppDomain.CurrentDomain.ProcessExit += (s, e) => { StopSession(); };

            try
            {
                RunTrace();
                return 0;
            }
            catch (Exception ex)
            {
                SendJson("{\"type\":\"error\",\"message\":\"" + EscapeJson(ex.Message) + "\"}");
                return 1;
            }
            finally
            {
                StopSession();
                try { if (_pipeWriter != null) _pipeWriter.Dispose(); } catch { }
                try { if (_pipeClient != null) _pipeClient.Dispose(); } catch { }
            }
        }

        private static void WatchParentPipe()
        {
            try
            {
                using (var reader = new StreamReader(_pipeClient, Encoding.UTF8, false, 256, true))
                {
                    while (!_stopping)
                    {
                        string line = reader.ReadLine();
                        if (line == null || line.Trim().Equals("STOP", StringComparison.OrdinalIgnoreCase))
                        {
                            break;
                        }
                    }
                }
            }
            catch
            {
                // Pipe closed
            }
            finally
            {
                StopSession();
            }
        }

        private static IntPtr AllocTraceProperties()
        {
            int structSize = Marshal.SizeOf(typeof(NativeEtw.EVENT_TRACE_PROPERTIES));
            int totalSize = structSize + 1024;
            IntPtr ptr = Marshal.AllocHGlobal(totalSize);
            byte[] zero = new byte[totalSize];
            Marshal.Copy(zero, 0, ptr, totalSize);

            var props = new NativeEtw.EVENT_TRACE_PROPERTIES();
            props.Wnode.BufferSize = (uint)totalSize;
            props.Wnode.Flags = NativeEtw.WNODE_FLAG_TRACED_GUID;
            props.Wnode.ClientContext = 1; // QPC
            props.BufferSize = 64;
            props.MinimumBuffers = 16;
            props.MaximumBuffers = 64;
            props.LogFileMode = NativeEtw.EVENT_TRACE_REAL_TIME_MODE;
            props.FlushTimer = 1;
            props.LoggerNameOffset = (uint)structSize;
            props.LogFileNameOffset = 0;

            Marshal.StructureToPtr(props, ptr, false);
            return ptr;
        }

        private static void StopSession()
        {
            if (_stopping) return;
            _stopping = true;

            if (_traceHandle != NativeEtw.INVALID_PROCESSTRACE_HANDLE)
            {
                try { NativeEtw.CloseTrace(_traceHandle); } catch { }
                _traceHandle = NativeEtw.INVALID_PROCESSTRACE_HANDLE;
            }

            IntPtr props = AllocTraceProperties();
            try
            {
                NativeEtw.ControlTraceW(0, SESSION_NAME, props, NativeEtw.EVENT_TRACE_CONTROL_STOP);
            }
            catch { }
            finally
            {
                Marshal.FreeHGlobal(props);
            }
            _sessionHandle = 0;
        }

        private static void RunTrace()
        {
            // Clean up any stale session left over
            IntPtr stopProps = AllocTraceProperties();
            try { NativeEtw.ControlTraceW(0, SESSION_NAME, stopProps, NativeEtw.EVENT_TRACE_CONTROL_STOP); }
            finally { Marshal.FreeHGlobal(stopProps); }

            IntPtr props = AllocTraceProperties();
            try
            {
                uint err = NativeEtw.StartTraceW(out _sessionHandle, SESSION_NAME, props);
                if (err != 0)
                {
                    if (err == 5)
                    {
                        throw new Exception("启动系统 USB 监控会话需要管理员权限 (ERROR_ACCESS_DENIED)");
                    }
                    throw new Exception("StartTraceW 失败，错误码: " + err);
                }
            }
            finally
            {
                Marshal.FreeHGlobal(props);
            }

            // Enable USBHUB3 (Default 0x1 | Rundown 0x8000 = 0x8001) for device VID/PID/Path mapping
            Guid hubGuid = NativeEtw.PROVIDER_USB_HUB3;
            NativeEtw.EnableTraceEx2(_sessionHandle, ref hubGuid, NativeEtw.EVENT_CONTROL_CODE_ENABLE_PROVIDER, NativeEtw.TRACE_LEVEL_INFORMATION, 0x8001UL, 0, 0, IntPtr.Zero);

            // Enable USB-UCX (Default 0x1 | PartialData 0x80 | FullDataBusTrace 0x100 | Rundown 0x8000 = 0x8181)
            Guid ucxGuid = NativeEtw.PROVIDER_USB_UCX;
            uint ucxErr = NativeEtw.EnableTraceEx2(_sessionHandle, ref ucxGuid, NativeEtw.EVENT_CONTROL_CODE_ENABLE_PROVIDER, NativeEtw.TRACE_LEVEL_INFORMATION, 0x8181UL, 0, 0, IntPtr.Zero);
            if (ucxErr != 0)
            {
                throw new Exception("EnableTraceEx2(USB-UCX) 失败，错误码: " + ucxErr);
            }

            // Request Rundown state capture for already-connected USB devices and active endpoints
            NativeEtw.EnableTraceEx2(_sessionHandle, ref hubGuid, NativeEtw.EVENT_CONTROL_CODE_CAPTURE_STATE, NativeEtw.TRACE_LEVEL_INFORMATION, 0x8001UL, 0, 0, IntPtr.Zero);
            NativeEtw.EnableTraceEx2(_sessionHandle, ref ucxGuid, NativeEtw.EVENT_CONTROL_CODE_CAPTURE_STATE, NativeEtw.TRACE_LEVEL_INFORMATION, 0x8001UL, 0, 0, IntPtr.Zero);

            _callbackDelegate = OnEventRecord;
            IntPtr loggerNamePtr = Marshal.StringToHGlobalUni(SESSION_NAME);
            try
            {
                var logfile = new NativeEtw.EVENT_TRACE_LOGFILEW();
                logfile.LogFileName = IntPtr.Zero;
                logfile.LoggerName = loggerNamePtr;
                logfile.ProcessTraceMode = NativeEtw.PROCESS_TRACE_MODE_REAL_TIME | NativeEtw.PROCESS_TRACE_MODE_EVENT_RECORD;
                logfile.EventRecordCallback = _callbackDelegate;

                _traceHandle = NativeEtw.OpenTraceW(ref logfile);
                if (_traceHandle == NativeEtw.INVALID_PROCESSTRACE_HANDLE)
                {
                    int wErr = Marshal.GetLastWin32Error();
                    throw new Exception("OpenTraceW 失败，错误码: " + wErr);
                }

                SendJson("{\"type\":\"ready\",\"session\":\"" + SESSION_NAME + "\"}");

                // Blocks until CloseTrace / StopSession
                NativeEtw.ProcessTrace(new ulong[] { _traceHandle }, 1, IntPtr.Zero, IntPtr.Zero);
            }
            finally
            {
                Marshal.FreeHGlobal(loggerNamePtr);
            }
        }

        private static void OnEventRecord(IntPtr recordPtr)
        {
            if (_stopping || recordPtr == IntPtr.Zero) return;

            var rec = (NativeEtw.EVENT_RECORD)Marshal.PtrToStructure(recordPtr, typeof(NativeEtw.EVENT_RECORD));
            Guid provider = rec.EventHeader.ProviderId;
            ushort id = rec.EventHeader.EventDescriptor.Id;

            if (provider == NativeEtw.PROVIDER_USB_HUB3)
            {
                if (id == 6 || id == 43)
                {
                    HandleHubDeviceInfo(recordPtr);
                }
                return;
            }

            if (provider == NativeEtw.PROVIDER_USB_UCX)
            {
                if (id == 6 || id == 16)
                {
                    HandleUcxEndpointInfo(recordPtr);
                }
                else if (id == 29 || id == 28)
                {
                    HandleUcxBulkComplete(recordPtr, rec);
                }
            }
        }

        private static void HandleHubDeviceInfo(IntPtr recordPtr)
        {
            ulong usbDev;
            if (!TryGetUInt64(recordPtr, "fid_UsbDevice", out usbDev) || usbDev == 0) return;

            string ifacePath = TryGetUnicodeString(recordPtr, "fid_DeviceInterfacePath") ?? "";
            string pdoName = TryGetUnicodeString(recordPtr, "fid_PdoName") ?? "";
            string desc = TryGetUnicodeString(recordPtr, "fid_DeviceDescription") ?? "";

            ushort vid = 0, pid = 0;
            TryGetStructUInt16(recordPtr, "fid_DeviceDescriptor", "fid_idVendor", out vid);
            TryGetStructUInt16(recordPtr, "fid_DeviceDescriptor", "fid_idProduct", out pid);

            byte[] cfgDesc = TryGetBytes(recordPtr, "fid_ConfigurationDescriptor");
            HashSet<byte> allowedEps = ResolveInterfaceEndpoints(cfgDesc, _targetInterface);

            var devInfo = new UsbDeviceInfo
            {
                UsbDevice = usbDev,
                Vid = vid,
                Pid = pid,
                Description = desc,
                InterfacePath = ifacePath,
                PdoName = pdoName,
                AllowedEndpoints = allowedEps
            };
            _devices[usbDev] = devInfo;

            string normPath = NormalizeInstance(ifacePath);
            string normPdo = pdoName.Trim().ToUpperInvariant();

            bool isExact = false;
            if (!string.IsNullOrEmpty(_targetUsbInstance) && !string.IsNullOrEmpty(normPath))
            {
                if (normPath.Contains(_targetUsbInstance))
                {
                    isExact = true;
                }
            }
            if (!isExact && !string.IsNullOrEmpty(_targetPdoName) && !string.IsNullOrEmpty(normPdo))
            {
                if (normPdo == _targetPdoName)
                {
                    isExact = true;
                }
            }

            if (isExact)
            {
                _exactMatched = true;
                bool newlyAdded = _matchedDevices.Add(usbDev);
                if (newlyAdded)
                {
                    SendJson(string.Format(
                        "{{\"type\":\"matched\",\"vid\":\"{0:X4}\",\"pid\":\"{1:X4}\",\"desc\":\"{2}\"}}",
                        vid, pid, EscapeJson(desc)));
                }
            }
            else if (_targetVid != 0 && vid == _targetVid && (_targetPid == 0 || pid == _targetPid))
            {
                _fallbackCandidates.Add(usbDev);
            }
        }

        private static void HandleUcxEndpointInfo(IntPtr recordPtr)
        {
            ulong usbDev, pipeHandle;
            if (!TryGetUInt64(recordPtr, "fid_UsbDevice", out usbDev) || usbDev == 0) return;
            if (!TryGetUInt64(recordPtr, "fid_PipeHandle", out pipeHandle) || pipeHandle == 0) return;

            byte epAddr = 0, bmAttr = 0;
            ushort maxPkt = 64;
            TryGetStructByte(recordPtr, "fid_UCX_Endpoint_Descriptor", "fid_bEndpointAddress", out epAddr);
            TryGetStructByte(recordPtr, "fid_UCX_Endpoint_Descriptor", "fid_bmAttributes", out bmAttr);
            TryGetStructUInt16(recordPtr, "fid_UCX_Endpoint_Descriptor", "fid_wMaxPacketSize", out maxPkt);

            _endpoints[pipeHandle] = new EndpointInfo
            {
                PipeHandle = pipeHandle,
                UsbDevice = usbDev,
                EndpointAddress = epAddr,
                Attributes = bmAttr,
                MaxPacketSize = (ushort)(maxPkt & 0x07FF)
            };
        }

        private static void HandleUcxBulkComplete(IntPtr recordPtr, NativeEtw.EVENT_RECORD rec)
        {
            if (rec.UserData == IntPtr.Zero || rec.UserDataLength < 24) return;

            // Hot-path filter: offset 8 is fid_UsbDevice (uint64), offset 16 is fid_PipeHandle (uint64)
            ulong usbDev = (ulong)Marshal.ReadInt64(rec.UserData, 8);
            bool isTarget = _exactMatched
                ? _matchedDevices.Contains(usbDev)
                : (_matchedDevices.Contains(usbDev) || _fallbackCandidates.Contains(usbDev));
            if (!isTarget) return;

            ulong pipeHandle = (ulong)Marshal.ReadInt64(rec.UserData, 16);

            EndpointInfo ep;
            bool hasEp = _endpoints.TryGetValue(pipeHandle, out ep);
            if (hasEp && !ep.IsBulk)
            {
                // Ignore Interrupt endpoints (modem status / CDC notifications)
                return;
            }

            UsbDeviceInfo dev;
            _devices.TryGetValue(usbDev, out dev);

            if (hasEp && dev != null && dev.AllowedEndpoints != null && dev.AllowedEndpoints.Count > 0)
            {
                if (!dev.AllowedEndpoints.Contains(ep.EndpointAddress))
                {
                    return;
                }
            }

            uint ntStatus;
            if (TryGetUInt32(recordPtr, "fid_IRP_NtStatus", out ntStatus) && ntStatus != 0)
            {
                return;
            }

            ushort dataLen;
            if (!TryGetUInt16(recordPtr, "fid_URB_TransferDataLength", out dataLen) || dataLen == 0)
            {
                return;
            }

            byte[] rawData = TryGetBytes(recordPtr, "fid_URB_TransferData");
            if (rawData == null || rawData.Length == 0) return;
            if (rawData.Length > dataLen)
            {
                byte[] trimmed = new byte[dataLen];
                Buffer.BlockCopy(rawData, 0, trimmed, 0, dataLen);
                rawData = trimmed;
            }

            bool isIn;
            if (hasEp)
            {
                isIn = ep.IsIn;
            }
            else
            {
                uint transferFlags = 0;
                TryGetStructUInt32(recordPtr, "fid_UCX_URB_BULK_OR_INTERRUPT_TRANSFER", "fid_URB_TransferFlags", out transferFlags);
                isIn = (transferFlags & 1) != 0;
            }

            // FTDI (VID 0x0403): strip 2-byte modem status header on every Bulk IN packet
            ushort vid = dev != null ? dev.Vid : _targetVid;
            if (isIn && vid == 0x0403)
            {
                int pktSize = (hasEp && ep.MaxPacketSize > 2) ? ep.MaxPacketSize : 64;
                rawData = StripFtdiStatusBytes(rawData, pktSize);
                if (rawData.Length == 0) return;
            }

            long unixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            try
            {
                if (rec.EventHeader.TimeStamp > 0)
                {
                    unixMs = DateTimeOffset.FromFileTime(rec.EventHeader.TimeStamp).ToUnixTimeMilliseconds();
                }
            }
            catch { }

            string dir = isIn ? "RX" : "TX";
            string b64 = Convert.ToBase64String(rawData);
            SendJson(string.Format("{{\"type\":\"data\",\"dir\":\"{0}\",\"ts\":{1},\"b64\":\"{2}\"}}", dir, unixMs, b64));
        }

        private static byte[] StripFtdiStatusBytes(byte[] raw, int maxPacketSize)
        {
            if (raw == null || raw.Length <= 2) return new byte[0];
            using (var ms = new MemoryStream(raw.Length))
            {
                int step = maxPacketSize > 2 ? maxPacketSize : 64;
                for (int off = 0; off < raw.Length; off += step)
                {
                    int chunkLen = Math.Min(step, raw.Length - off);
                    if (chunkLen > 2)
                    {
                        ms.Write(raw, off + 2, chunkLen - 2);
                    }
                }
                return ms.ToArray();
            }
        }

        // Parse USB Configuration Descriptor to isolate endpoints belonging to target MI_xx interface
        private static HashSet<byte> ResolveInterfaceEndpoints(byte[] cfg, int targetIface)
        {
            if (cfg == null || cfg.Length < 9 || targetIface < 0) return null;

            var ifaceBulkEps = new Dictionary<int, List<byte>>();
            var ifaceClasses = new Dictionary<int, byte>();
            var cdcUnionDataIface = new Dictionary<int, int>();
            int currentIface = -1;
            int offset = 0;

            while (offset + 2 <= cfg.Length)
            {
                int len = cfg[offset];
                if (len < 2 || offset + len > cfg.Length) break;
                byte descType = cfg[offset + 1];

                if (descType == 0x04 && len >= 9) // Interface Descriptor
                {
                    currentIface = cfg[offset + 2];
                    ifaceClasses[currentIface] = cfg[offset + 5];
                    if (!ifaceBulkEps.ContainsKey(currentIface))
                    {
                        ifaceBulkEps[currentIface] = new List<byte>();
                    }
                }
                else if (descType == 0x24 && len >= 5 && currentIface >= 0) // CS_INTERFACE (CDC)
                {
                    // Subtype 0x06 = Union Functional Descriptor: [3]=bMasterInterface, [4]=bSlaveInterface0
                    if (cfg[offset + 2] == 0x06)
                    {
                        cdcUnionDataIface[cfg[offset + 3]] = cfg[offset + 4];
                    }
                }
                else if (descType == 0x05 && len >= 7 && currentIface >= 0) // Endpoint Descriptor
                {
                    byte epAddr = cfg[offset + 2];
                    byte bmAttr = cfg[offset + 3];
                    if ((bmAttr & 0x03) == 0x02)
                    {
                        ifaceBulkEps[currentIface].Add(epAddr);
                    }
                }

                offset += len;
            }

            // If device only has 1 interface with bulk endpoints, no restriction needed
            int bulkIfaceCount = 0;
            foreach (var kv in ifaceBulkEps)
            {
                if (kv.Value.Count > 0) bulkIfaceCount++;
            }
            if (bulkIfaceCount <= 1) return null;

            if (ifaceBulkEps.ContainsKey(targetIface) && ifaceBulkEps[targetIface].Count > 0)
            {
                return new HashSet<byte>(ifaceBulkEps[targetIface]);
            }

            // CDC-ACM: MI_xx is Control interface (class 0x02), actual Bulk data is on linked Data interface
            int dataIface;
            if (cdcUnionDataIface.TryGetValue(targetIface, out dataIface) &&
                ifaceBulkEps.ContainsKey(dataIface) && ifaceBulkEps[dataIface].Count > 0)
            {
                return new HashSet<byte>(ifaceBulkEps[dataIface]);
            }

            byte cls;
            if (ifaceClasses.TryGetValue(targetIface, out cls) && cls == 0x02 &&
                ifaceBulkEps.ContainsKey(targetIface + 1) && ifaceBulkEps[targetIface + 1].Count > 0)
            {
                return new HashSet<byte>(ifaceBulkEps[targetIface + 1]);
            }

            return null;
        }

        private static string NormalizeInstance(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Trim().ToUpperInvariant();
            if (s.StartsWith("\\\\?\\")) s = s.Substring(4);
            s = s.Replace('#', '\\');
            int brace = s.IndexOf("\\{", StringComparison.Ordinal);
            if (brace > 0) s = s.Substring(0, brace);
            return s;
        }

        private static void SendJson(string line)
        {
            if (_stopping || _pipeWriter == null) return;
            lock (WriteLock)
            {
                try
                {
                    _pipeWriter.WriteLine(line);
                }
                catch
                {
                    StopSession();
                }
            }
        }

        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", "").Replace("\n", " ");
        }

        // ==================== TDH Property Helpers ====================
        private static byte[] GetPropertyRaw(IntPtr recordPtr, params string[] path)
        {
            var descs = new NativeEtw.PROPERTY_DATA_DESCRIPTOR[path.Length];
            var ptrs = new IntPtr[path.Length];
            try
            {
                for (int i = 0; i < path.Length; i++)
                {
                    ptrs[i] = Marshal.StringToHGlobalUni(path[i]);
                    descs[i].PropertyName = (ulong)ptrs[i].ToInt64();
                    descs[i].ArrayIndex = uint.MaxValue;
                }

                uint size;
                uint status = NativeEtw.TdhGetPropertySize(recordPtr, 0, IntPtr.Zero, (uint)descs.Length, descs, out size);
                if (status != 0 || size == 0) return null;

                byte[] buf = new byte[size];
                status = NativeEtw.TdhGetProperty(recordPtr, 0, IntPtr.Zero, (uint)descs.Length, descs, size, buf);
                if (status != 0) return null;
                return buf;
            }
            finally
            {
                for (int i = 0; i < ptrs.Length; i++)
                {
                    if (ptrs[i] != IntPtr.Zero) Marshal.FreeHGlobal(ptrs[i]);
                }
            }
        }

        private static bool TryGetUInt64(IntPtr rec, string name, out ulong val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, name);
            if (b == null || b.Length < 8) return false;
            val = BitConverter.ToUInt64(b, 0);
            return true;
        }

        private static bool TryGetUInt32(IntPtr rec, string name, out uint val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, name);
            if (b == null || b.Length < 4) return false;
            val = BitConverter.ToUInt32(b, 0);
            return true;
        }

        private static bool TryGetUInt16(IntPtr rec, string name, out ushort val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, name);
            if (b == null || b.Length < 2) return false;
            val = BitConverter.ToUInt16(b, 0);
            return true;
        }

        private static bool TryGetStructUInt32(IntPtr rec, string structName, string fieldName, out uint val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, structName, fieldName);
            if (b == null || b.Length < 4) return false;
            val = BitConverter.ToUInt32(b, 0);
            return true;
        }

        private static bool TryGetStructUInt16(IntPtr rec, string structName, string fieldName, out ushort val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, structName, fieldName);
            if (b == null || b.Length < 2) return false;
            val = BitConverter.ToUInt16(b, 0);
            return true;
        }

        private static bool TryGetStructByte(IntPtr rec, string structName, string fieldName, out byte val)
        {
            val = 0;
            byte[] b = GetPropertyRaw(rec, structName, fieldName);
            if (b == null || b.Length < 1) return false;
            val = b[0];
            return true;
        }

        private static string TryGetUnicodeString(IntPtr rec, string name)
        {
            byte[] b = GetPropertyRaw(rec, name);
            if (b == null || b.Length < 2) return null;
            return Encoding.Unicode.GetString(b).TrimEnd('\0');
        }

        private static byte[] TryGetBytes(IntPtr rec, string name)
        {
            return GetPropertyRaw(rec, name);
        }
    }
}
