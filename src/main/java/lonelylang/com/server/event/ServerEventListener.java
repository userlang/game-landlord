package lonelylang.com.server.event;


import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.enums.ServerEventCode;

import java.lang.reflect.InvocationTargetException;
import java.util.HashMap;
import java.util.Map;

public interface ServerEventListener {

	void call(ClientSide client, String data);

	//存储所有监听器
	Map<ServerEventCode, ServerEventListener> LISTENER_MAP = new HashMap<>();

//	String LISTENER_PREFIX = "org.nico.ratel.landlords.server.event.ServerEventListener_";
	String LISTENER_PREFIX = "server.event.ServerEventListener_";


	@SuppressWarnings("unchecked")
	static ServerEventListener get(ServerEventCode code) {
		ServerEventListener listener = null;
		try {
			//如果code对应的监听器存在  就拿出来
			if (ServerEventListener.LISTENER_MAP.containsKey(code)) {
				listener = ServerEventListener.LISTENER_MAP.get(code);
			} else {
				//监听器荐椎+编码名称
				String eventListener = LISTENER_PREFIX + code.name();
				Class<ServerEventListener> listenerClass = (Class<ServerEventListener>) Class.forName(eventListener);
				try {
					listener = listenerClass.getDeclaredConstructor().newInstance();
				} catch (InvocationTargetException | NoSuchMethodException e) {
					e.printStackTrace();
				}
				ServerEventListener.LISTENER_MAP.put(code, listener);
			}
			return listener;
		} catch (ClassNotFoundException | InstantiationException | IllegalAccessException e) {
			e.printStackTrace();
		}
		return null;
	}

}
